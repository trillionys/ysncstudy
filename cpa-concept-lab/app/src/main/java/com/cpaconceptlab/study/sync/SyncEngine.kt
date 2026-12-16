package com.cpaconceptlab.study.sync

import android.content.SharedPreferences
import androidx.room.withTransaction
import com.cpaconceptlab.study.data.local.AppDatabase
import com.cpaconceptlab.study.data.local.RemoteStudyDayEntity
import com.cpaconceptlab.study.data.local.StudyDayEntity
import com.cpaconceptlab.study.data.local.SyncSentEntity
import com.cpaconceptlab.study.data.repository.SettingsRepository
import com.cpaconceptlab.study.data.repository.StudyRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import java.io.IOException
import java.util.UUID

/**
 * 학습기록 동기화(앱 ↔ PC 버전). 형식·흐름: docs/SYNC.md.
 *  - 로그인(구글) 한 경우에만 동작한다. 로그인하지 않으면 기기 안에만 저장된다.
 *  - 보낼 기록은 '마지막으로 보낸 지문(sync_sent)'과 비교해 달라진 레코드만 고른다.
 *    그래서 풀이·북마크·메모·백업 복원 등 어떤 경로로 바뀌어도 빠짐없이 보낸다.
 */
class SyncEngine(
    private val db: AppDatabase,
    private val study: StudyRepository,
    private val settings: SettingsRepository,
    private val api: FirebaseRest,
    /** 로그인 정보(토큰). 백업 대상이 아니다 */
    private val auth: SharedPreferences,
    /** 기기 ID. 앱 백업과 함께 옮겨져 같은 기기의 학습일이 이중 집계되지 않게 한다 */
    private val device: SharedPreferences,
    private val conceptIds: suspend () -> List<String>,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    enum class Phase { OFF, SYNCING, SYNCED, ERROR, OFFLINE }

    data class State(
        val signedIn: Boolean = false,
        val email: String = "",
        val name: String = "",
        val phase: Phase = Phase.OFF,
        val message: String = "동기화 꺼짐 · 로그인 안 함",
        val lastSyncedAt: Long = 0,
    )

    private val dao = db.progressDao()
    private val mutex = Mutex()
    private val _state = MutableStateFlow(initialState())
    val state: StateFlow<State> = _state.asStateFlow()

    val deviceId: String
        get() = device.getString(K_DEVICE, null) ?: UUID.randomUUID().toString().also { device.edit().putString(K_DEVICE, it).apply() }

    private fun initialState(): State {
        val s = session() ?: return State()
        val last = auth.getLong(K_LAST_SYNC, 0)
        return State(true, s.email, s.name, Phase.SYNCED, if (last > 0) "동기화됨" else "동기화 대기", last)
    }

    val signedIn get() = session() != null

    /* ── 로그인 ── */

    /** 구글 ID 토큰으로 로그인 후 첫 동기화(이 기기 기록 업로드 + 계정 기록 병합) */
    suspend fun signIn(googleIdToken: String) = mutex.withLock {
        _state.value = _state.value.copy(phase = Phase.SYNCING, message = "로그인 중…")
        val s = try {
            api.signInWithGoogle(googleIdToken, clock())
        } catch (e: Exception) {
            _state.value = State(message = "로그인하지 못했습니다: ${humanize(e)}", phase = Phase.ERROR)
            throw e
        }
        val prevUid = auth.getString(K_LAST_UID, null)
        if (prevUid != null && prevUid != s.uid) {
            // 다른 계정: 이전 계정 기록이 섞이지 않게 이 기기 학습기록을 비운다(이전 계정 기록은 그 계정 클라우드에 남아 있다)
            study.clearAllLearningData(conceptIds())
            auth.edit().putLong(K_SEEN_RESET, 0).putLong(K_LAST_PULL, 0).apply()
        }
        if (prevUid != s.uid || auth.getLong(K_LAST_PULL, 0) == 0L) {
            dao.clearSyncSent() // 처음 연결: 이 기기 기록 전체를 보낸다
            auth.edit().putLong(K_LAST_PULL, 0).apply()
        }
        save(s)
        auth.edit().putString(K_LAST_UID, s.uid).apply()
        _state.value = State(true, s.email, s.name, Phase.SYNCING, "동기화 중…")
        runSync()
    }

    /** 로그아웃: 보낼 기록을 먼저 보내고 동기화만 멈춘다(기기 기록은 그대로) */
    suspend fun signOut() {
        if (signedIn) runCatching { sync() }
        mutex.withLock {
            auth.edit().remove(K_TOKEN).remove(K_REFRESH).remove(K_EXP).remove(K_UID).remove(K_EMAIL).remove(K_NAME).apply()
            _state.value = State()
        }
    }

    /* ── 동기화 ── */

    suspend fun sync(): Boolean = mutex.withLock { runSync() }

    private suspend fun runSync(): Boolean {
        if (session() == null) return false
        _state.value = _state.value.copy(phase = Phase.SYNCING, message = "동기화 중…")
        return try {
            val token = token()
            val uid = session()!!.uid
            val meta = api.getDoc("users/$uid", token)
            if (meta == null) {
                api.commit(listOf(api.setWrite("users/$uid", mapOf("schema" to SyncFormat.SCHEMA, "resetAt" to 0L), "updatedAt")), token)
            } else {
                checkReset((meta.fields["resetAt"] as? Number)?.toLong() ?: 0L)
            }
            pull(uid, token)
            val sent = push(uid, token)
            val now = clock()
            auth.edit().putLong(K_LAST_SYNC, now).apply()
            _state.value = _state.value.copy(phase = Phase.SYNCED, message = if (sent > 0) "동기화됨 · ${sent}건 보냄" else "동기화됨", lastSyncedAt = now)
            true
        } catch (e: SignedOut) {
            _state.value = State(message = "로그인이 만료되었습니다. 다시 로그인해 주세요.", phase = Phase.ERROR)
            false
        } catch (e: Exception) {
            val offline = e is IOException && e !is FirebaseRest.HttpError
            _state.value = _state.value.copy(
                phase = if (offline) Phase.OFFLINE else Phase.ERROR,
                message = if (offline) "오프라인 · 연결되면 다시 보냅니다" else "동기화 오류: ${humanize(e)}",
            )
            false
        }
    }

    private suspend fun checkReset(resetAt: Long) {
        if (resetAt > auth.getLong(K_SEEN_RESET, 0)) {
            // 다른 기기에서 학습기록을 삭제했다 → 이 기기도 삭제
            study.clearAllLearningData(conceptIds())
            auth.edit().putLong(K_SEEN_RESET, resetAt).putLong(K_LAST_PULL, 0).apply()
        }
    }

    private suspend fun pull(uid: String, token: String) {
        val since = auth.getLong(K_LAST_PULL, 0)
        val docs = api.query("users/$uid", "shards", since.takeIf { it > 0 }, token)
        if (docs.isEmpty()) return
        var maxU = since
        val me = deviceId
        db.withTransaction {
            val qpLocal = dao.allQuestionProgress().associateBy { SyncFormat.qpKey(it.questionId, it.mode) }.toMutableMap()
            val cpLocal = dao.allConceptProgress().associateBy { it.conceptId }.toMutableMap()
            val wnLocal = dao.allWrongNotes().associateBy { SyncFormat.qpKey(it.questionId, it.mode) }.toMutableMap()
            val sdLocal = dao.allStudyDays().associateBy { it.epochDay }.toMutableMap()
            val rsdLocal = dao.allRemoteStudyDays().associateBy { SyncFormat.sdKey(it.epochDay, it.deviceId) }.toMutableMap()
            val sentPut = mutableListOf<SyncSentEntity>()
            val sentDrop = mutableListOf<String>()

            fun settle(k: String, merged: Map<String, Any?>, remote: Map<String, Any?>) {
                if (SyncFormat.fingerprint(merged) == SyncFormat.fingerprint(remote)) sentPut += SyncSentEntity(k, SyncFormat.fingerprint(merged))
                else sentDrop += k // 로컬이 더 새롭다 → 다시 보낸다
            }

            for (d in docs) {
                maxU = maxOf(maxU, (d.fields["u"] as? Number)?.toLong() ?: 0L)
                val kind = d.id.trimEnd { it.isDigit() }
                @Suppress("UNCHECKED_CAST")
                val recs = d.fields["r"] as? Map<String, Any?> ?: continue
                for ((key, raw) in recs) {
                    @Suppress("UNCHECKED_CAST")
                    val remote = raw as? Map<String, Any?> ?: continue
                    val k = "$kind:$key"
                    when (kind) {
                        "qp" -> {
                            val local = qpLocal[key]?.let(SyncFormat::qp)
                            val merged = SyncFormat.mergeQp(local, remote)
                            if (local == null || SyncFormat.fingerprint(local) != SyncFormat.fingerprint(merged)) {
                                val e = SyncFormat.qpEntity(key, merged); dao.upsertQuestionProgress(e); qpLocal[key] = e
                            }
                            settle(k, merged, remote)
                        }
                        "cp" -> {
                            val local = cpLocal[key]?.takeUnless(SyncFormat::isEmptyCp)?.let(SyncFormat::cp)
                            val merged = SyncFormat.mergeCp(local, remote)
                            if (local == null || SyncFormat.fingerprint(local) != SyncFormat.fingerprint(merged)) {
                                val e = SyncFormat.cpEntity(key, merged); dao.upsertConceptProgress(e); cpLocal[key] = e
                            }
                            settle(k, merged, remote)
                        }
                        "wn" -> {
                            val local = wnLocal[key]?.let(SyncFormat::wn)
                            val merged = SyncFormat.mergeWn(local, remote)
                            if (local == null || SyncFormat.fingerprint(local) != SyncFormat.fingerprint(merged)) {
                                val e = SyncFormat.wnEntity(key, merged); dao.upsertWrongNote(e); wnLocal[key] = e
                            }
                            settle(k, merged, remote)
                        }
                        "sd" -> {
                            val day = key.substringBefore('|').toLongOrNull() ?: continue
                            val dev = key.substringAfter('|')
                            val s = remote.int("s"); val c = remote.int("c"); val ms = remote.long("ms")
                            if (dev == me) {
                                // 이 기기 기록(재설치·백업 복원): 큰 값 유지
                                val cur = sdLocal[day]
                                val next = StudyDayEntity(day, maxOf(cur?.solvedCount ?: 0, s), maxOf(cur?.correctCount ?: 0, c), maxOf(cur?.studyMs ?: 0, ms))
                                if (next != cur) { dao.upsertStudyDay(next); sdLocal[day] = next }
                                if (next.solvedCount == s && next.correctCount == c && next.studyMs == ms) {
                                    sentPut += SyncSentEntity(k, SyncFormat.fingerprint(SyncFormat.sdBody(s, c, ms)))
                                } else sentDrop += k
                            } else {
                                val cur = rsdLocal[key]
                                val t = remote.long("t")
                                if (cur == null || t > cur.updatedAt) {
                                    val e = RemoteStudyDayEntity(day, dev, s, c, ms, t)
                                    dao.upsertRemoteStudyDays(listOf(e)); rsdLocal[key] = e
                                }
                            }
                        }
                        "st" -> if (key == SyncFormat.ST_KEY) {
                            val (lt, lv) = settings.synced()
                            val rt = remote.long("t")
                            when {
                                rt > lt -> { settings.applySynced(rt, SyncFormat.stValue(remote)); sentPut += SyncSentEntity(k, SyncFormat.fingerprint(SyncFormat.st(rt, SyncFormat.stValue(remote)))) }
                                rt == lt && SyncFormat.st(lt, lv) == SyncFormat.st(rt, SyncFormat.stValue(remote)) -> sentPut += SyncSentEntity(k, SyncFormat.fingerprint(SyncFormat.st(lt, lv)))
                                else -> sentDrop += k
                            }
                        }
                    }
                }
            }
            if (sentPut.isNotEmpty()) dao.upsertSyncSent(sentPut)
            if (sentDrop.isNotEmpty()) dao.deleteSyncSent(sentDrop)
        }
        auth.edit().putLong(K_LAST_PULL, maxU).apply()
    }

    /** 달라진 레코드를 조각별로 묶어 보낸다. 반환: 보낸 레코드 수 */
    private suspend fun push(uid: String, token: String): Int {
        val now = clock()
        val me = deviceId
        val sent = dao.allSyncSent().associate { it.key to it.hash }
        // kind:key → (보낼 레코드, 지문)
        val out = LinkedHashMap<String, Pair<Map<String, Any?>, Long>>()
        fun consider(k: String, rec: Map<String, Any?>, fp: Long = SyncFormat.fingerprint(rec)) { if (sent[k] != fp) out[k] = rec to fp }

        dao.allQuestionProgress().forEach { consider("qp:" + SyncFormat.qpKey(it.questionId, it.mode), SyncFormat.qp(it)) }
        dao.allConceptProgress().filterNot(SyncFormat::isEmptyCp).forEach { consider("cp:" + it.conceptId, SyncFormat.cp(it)) }
        dao.allWrongNotes().forEach { consider("wn:" + SyncFormat.qpKey(it.questionId, it.mode), SyncFormat.wn(it)) }
        dao.allStudyDays().forEach {
            consider("sd:" + SyncFormat.sdKey(it.epochDay, me), SyncFormat.sd(now, it.solvedCount, it.correctCount, it.studyMs),
                SyncFormat.fingerprint(SyncFormat.sdBody(it.solvedCount, it.correctCount, it.studyMs)))
        }
        val (st, sv) = settings.synced()
        if (st > 0) consider("st:" + SyncFormat.ST_KEY, SyncFormat.st(st, sv))
        if (out.isEmpty()) return 0

        val byShard = LinkedHashMap<String, MutableMap<String, Map<String, Any?>>>()
        for ((k, v) in out) {
            val kind = k.substringBefore(':'); val key = k.substringAfter(':')
            byShard.getOrPut(SyncFormat.shardOf(kind, key)) { LinkedHashMap() }[key] = v.first
        }
        val writes: List<JsonObject> = byShard.map { (sid, recs) -> api.mergeRecordsWrite("users/$uid/shards/$sid", recs) }
        writes.chunked(400).forEach { api.commit(it, token) }
        dao.upsertSyncSent(out.map { (k, v) -> SyncSentEntity(k, v.second) })
        return out.size
    }

    /* ── 삭제 ── */

    /** 학습기록 전체 삭제. 로그인 중이면 클라우드 기록도 지우고 다른 기기에도 삭제를 알린다(resetAt) */
    suspend fun clearEverywhere() = mutex.withLock {
        val now = clock()
        study.clearAllLearningData(conceptIds())
        val s = session() ?: return@withLock
        val token = token()
        deleteShards(s.uid, token)
        api.commit(listOf(api.setWrite("users/${s.uid}", mapOf("schema" to SyncFormat.SCHEMA, "resetAt" to now), "updatedAt")), token)
        auth.edit().putLong(K_SEEN_RESET, now).putLong(K_LAST_PULL, 0).apply()
        _state.value = _state.value.copy(phase = Phase.SYNCED, message = "모든 기기의 학습기록을 삭제했습니다")
    }

    /** 클라우드의 내 동기화 데이터 전부 삭제 후 로그아웃(기기 안의 기록은 남는다) */
    suspend fun deleteCloudData() = mutex.withLock {
        val s = session() ?: return@withLock
        val token = token()
        deleteShards(s.uid, token)
        api.commit(listOf(api.deleteWrite("users/${s.uid}")), token)
        dao.clearSyncSent()
        auth.edit().clear().apply()
        _state.value = State(message = "클라우드 동기화 데이터를 삭제했습니다")
    }

    private suspend fun deleteShards(uid: String, token: String) {
        val all = api.query("users/$uid", "shards", null, token)
        all.chunked(400).forEach { chunk -> api.commit(chunk.map { api.deleteWrite("users/$uid/shards/${it.id}") }, token) }
    }

    /* ── 토큰 ── */

    private class SignedOut : Exception()

    private fun session(): FirebaseRest.Session? {
        val uid = auth.getString(K_UID, null) ?: return null
        val refresh = auth.getString(K_REFRESH, null) ?: return null
        return FirebaseRest.Session(uid, auth.getString(K_TOKEN, "")!!, refresh, auth.getLong(K_EXP, 0), auth.getString(K_EMAIL, "")!!, auth.getString(K_NAME, "")!!)
    }

    private fun save(s: FirebaseRest.Session) {
        auth.edit().putString(K_UID, s.uid).putString(K_TOKEN, s.idToken).putString(K_REFRESH, s.refreshToken).putLong(K_EXP, s.expiresAt)
            .putString(K_EMAIL, s.email).putString(K_NAME, s.name).apply()
    }

    private suspend fun token(): String {
        val s = session() ?: throw SignedOut()
        if (s.expiresAt - clock() > 5 * 60_000 && s.idToken.isNotEmpty()) return s.idToken
        val r = try {
            api.refresh(s, clock())
        } catch (e: FirebaseRest.HttpError) {
            if (e.code in 400..403) { // 갱신 토큰 만료·계정 해지 → 로그아웃
                auth.edit().remove(K_TOKEN).remove(K_REFRESH).remove(K_EXP).remove(K_UID).apply()
                throw SignedOut()
            }
            throw e
        }
        save(r)
        return r.idToken
    }

    private fun humanize(e: Throwable): String = when {
        e is FirebaseRest.HttpError && e.code == 403 -> "권한이 없습니다(보안 규칙)"
        e is FirebaseRest.HttpError && e.body.contains("OPERATION_NOT_ALLOWED") -> "Firebase 에서 Google 로그인이 꺼져 있습니다"
        e is FirebaseRest.HttpError -> "서버 응답 ${e.code}"
        e is IOException -> "네트워크 연결을 확인해 주세요"
        else -> e.message ?: e::class.java.simpleName
    }

    private fun Map<String, Any?>.int(k: String) = ((this[k] as? Number)?.toLong() ?: 0L).toInt()
    private fun Map<String, Any?>.long(k: String) = (this[k] as? Number)?.toLong() ?: 0L

    companion object {
        const val PREFS_AUTH = "sync_auth"
        const val PREFS_DEVICE = "sync_device"
        private const val K_DEVICE = "device_id"
        private const val K_UID = "uid"
        private const val K_LAST_UID = "last_uid"
        private const val K_TOKEN = "id_token"
        private const val K_REFRESH = "refresh_token"
        private const val K_EXP = "expires_at"
        private const val K_EMAIL = "email"
        private const val K_NAME = "name"
        private const val K_SEEN_RESET = "seen_reset"
        private const val K_LAST_PULL = "last_pull"
        private const val K_LAST_SYNC = "last_sync"
    }
}

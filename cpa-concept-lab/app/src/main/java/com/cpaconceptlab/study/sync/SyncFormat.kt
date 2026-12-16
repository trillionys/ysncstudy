package com.cpaconceptlab.study.sync

import com.cpaconceptlab.study.data.local.ConceptProgressEntity
import com.cpaconceptlab.study.data.local.QuestionProgressEntity
import com.cpaconceptlab.study.data.local.WrongNoteEntity
import com.cpaconceptlab.study.data.repository.SyncedSettings

/**
 * 학습기록 동기화 형식(docs/SYNC.md, schema 1). PC 버전 src/sync/format.ts 와 같은 규칙.
 * 레코드는 Firestore 맵 값으로 주고받는다. 정수는 Long, 실수는 Double, 없는 값은 null.
 */
object SyncFormat {
    const val SCHEMA = 1L
    val SHARDS = mapOf("qp" to 32, "cp" to 8, "wn" to 8, "sd" to 1, "st" to 1)

    /** FNV-1a 32bit(UTF-8), 부호 없는 값 */
    fun fnv1a(s: String): Long {
        var h = 2166136261L
        for (b in s.toByteArray(Charsets.UTF_8)) {
            h = h xor (b.toLong() and 0xff)
            h = (h * 16777619L) and 0xffffffffL
        }
        return h
    }

    fun shardOf(kind: String, key: String): String = kind + (fnv1a(key) % SHARDS.getValue(kind))

    /** 레코드 지문(키 순서 무관). 보낸 기록과 달라졌는지 판단하는 데만 쓴다. */
    fun fingerprint(rec: Map<String, Any?>): Long = fnv64(rec.toSortedMap().entries.joinToString(";") { (k, v) -> "$k=${canon(v)}" })

    private fun canon(v: Any?): String = when (v) {
        null -> "n"
        is Double -> if (v == Math.floor(v) && !v.isInfinite() && kotlin.math.abs(v) < 1e15) "i${v.toLong()}" else "d$v"
        is Number -> "i${v.toLong()}"
        is Boolean -> if (v) "T" else "F"
        else -> "s$v"
    }

    private fun fnv64(s: String): Long {
        var h = -0x340d631b7bdddcdbL // 14695981039346656037
        for (b in s.toByteArray(Charsets.UTF_8)) { h = h xor (b.toLong() and 0xff); h *= 0x100000001b3L }
        return h
    }

    /* ── 값 꺼내기(웹은 정수도 double 로 줄 수 있으므로 너그럽게) ── */
    fun Map<String, Any?>.long(k: String): Long = (this[k] as? Number)?.toLong() ?: 0L
    fun Map<String, Any?>.longOrNull(k: String): Long? = (this[k] as? Number)?.toLong()
    fun Map<String, Any?>.int(k: String): Int = long(k).coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt()
    fun Map<String, Any?>.double(k: String): Double = (this[k] as? Number)?.toDouble() ?: 0.0
    fun Map<String, Any?>.bool(k: String): Boolean = this[k] as? Boolean ?: false
    fun Map<String, Any?>.str(k: String): String = this[k] as? String ?: ""

    /* ── qp: 문항 진도 ── */
    fun qpKey(qid: String, mode: String) = "$qid|$mode"

    fun qp(e: QuestionProgressEntity): Map<String, Any?> = mapOf(
        "t" to e.lastAnsweredAt, "fa" to e.firstAnsweredAt, "ta" to e.totalAttempts.toLong(), "ca" to e.correctAttempts.toLong(),
        "wa" to e.wrongAttempts.toLong(), "sk" to e.streak.toLong(), "lc" to e.lastCorrect, "rm" to e.totalResponseMs,
        "sg" to e.stage.toLong(), "nr" to e.nextReviewAt, "m" to e.mastery,
    )

    fun qpEntity(key: String, r: Map<String, Any?>): QuestionProgressEntity {
        val i = key.lastIndexOf('|')
        return QuestionProgressEntity(
            questionId = key.substring(0, i), mode = key.substring(i + 1), firstAnsweredAt = r.long("fa"),
            totalAttempts = r.int("ta"), correctAttempts = r.int("ca"), wrongAttempts = r.int("wa"), streak = r.int("sk"),
            lastAnsweredAt = r.long("t"), lastCorrect = r.bool("lc"), totalResponseMs = r.long("rm"), stage = r.int("sg"),
            nextReviewAt = r.long("nr"), mastery = r.double("m"),
        )
    }

    /** 마지막 풀이가 늦은 쪽, 같으면 시도 수가 많은 쪽 */
    fun mergeQp(local: Map<String, Any?>?, remote: Map<String, Any?>): Map<String, Any?> = when {
        local == null -> remote
        remote.long("t") != local.long("t") -> if (remote.long("t") > local.long("t")) remote else local
        else -> if (remote.long("ta") > local.long("ta")) remote else local
    }

    /* ── cp: 개념 진도·북마크·메모 ── */
    fun cp(e: ConceptProgressEntity): Map<String, Any?> = mapOf(
        "t" to maxOf(e.lastStudiedAt ?: 0L, e.editedAt), "fs" to e.firstStudiedAt, "ls" to e.lastStudiedAt, "vc" to e.viewCount.toLong(),
        "bac" to e.basicAttemptCount.toLong(), "bcc" to e.basicCorrectCount.toLong(), "aac" to e.advancedAttemptCount.toLong(),
        "acc" to e.advancedCorrectCount.toLong(), "ml" to e.masteryLevel, "nr" to e.nextReviewAt, "bm" to e.isBookmarked,
        "me" to e.memo, "et" to e.editedAt,
    )

    fun cpEntity(id: String, r: Map<String, Any?>): ConceptProgressEntity = ConceptProgressEntity(
        conceptId = id, firstStudiedAt = r.longOrNull("fs"), lastStudiedAt = r.longOrNull("ls"), viewCount = r.int("vc"),
        basicAttemptCount = r.int("bac"), basicCorrectCount = r.int("bcc"), advancedAttemptCount = r.int("aac"),
        advancedCorrectCount = r.int("acc"), masteryLevel = r.str("ml").ifEmpty { "NOT_STARTED" }, nextReviewAt = r.longOrNull("nr"),
        isBookmarked = r.bool("bm"), memo = r.str("me").take(2000), editedAt = r.long("et"),
    )

    /** 아무것도 하지 않은 개념(초기화 직후 행)은 보내지 않는다 */
    fun isEmptyCp(e: ConceptProgressEntity) = e.viewCount == 0 && e.lastStudiedAt == null && e.basicAttemptCount == 0 &&
        e.advancedAttemptCount == 0 && !e.isBookmarked && e.memo.isEmpty() && e.editedAt == 0L

    /** 필드별 병합: 횟수는 큰 값, 처음 학습은 이른 값, 숙달 단계는 마지막 학습이 늦은 쪽, 북마크·메모는 나중에 고친 쪽 */
    fun mergeCp(local: Map<String, Any?>?, remote: Map<String, Any?>): Map<String, Any?> {
        if (local == null) return remote
        val studyNewer = if ((remote.longOrNull("ls") ?: 0) > (local.longOrNull("ls") ?: 0)) remote else local
        val editNewer = if (remote.long("et") > local.long("et")) remote else local
        val ls = listOfNotNull(local.longOrNull("ls"), remote.longOrNull("ls")).maxOrNull()
        val et = maxOf(local.long("et"), remote.long("et"))
        return mapOf(
            "fs" to listOfNotNull(local.longOrNull("fs"), remote.longOrNull("fs")).minOrNull(),
            "ls" to ls,
            "vc" to maxOf(local.long("vc"), remote.long("vc")),
            "bac" to maxOf(local.long("bac"), remote.long("bac")), "bcc" to maxOf(local.long("bcc"), remote.long("bcc")),
            "aac" to maxOf(local.long("aac"), remote.long("aac")), "acc" to maxOf(local.long("acc"), remote.long("acc")),
            "ml" to studyNewer.str("ml").ifEmpty { "NOT_STARTED" }, "nr" to studyNewer.longOrNull("nr"),
            "bm" to editNewer.bool("bm"), "me" to editNewer.str("me"), "et" to et,
            "t" to maxOf(ls ?: 0L, et),
        )
    }

    /* ── wn: 오답노트 ── */
    fun wn(e: WrongNoteEntity): Map<String, Any?> = mapOf(
        "t" to maxOf(e.lastWrongAt, e.resolvedAt ?: 0L), "ua" to e.lastUserAnswer.take(200), "wc" to e.wrongCount.toLong(),
        "fw" to e.firstWrongAt, "lw" to e.lastWrongAt, "rs" to e.isResolved, "ra" to e.resolvedAt,
    )

    fun wnEntity(key: String, r: Map<String, Any?>): WrongNoteEntity {
        val i = key.lastIndexOf('|')
        return WrongNoteEntity(
            questionId = key.substring(0, i), mode = key.substring(i + 1), lastUserAnswer = r.str("ua").take(200), wrongCount = r.int("wc"),
            firstWrongAt = r.long("fw"), lastWrongAt = r.long("lw"), isResolved = r.bool("rs"), resolvedAt = r.longOrNull("ra"),
        )
    }

    fun mergeWn(local: Map<String, Any?>?, remote: Map<String, Any?>): Map<String, Any?> = when {
        local == null -> remote
        remote.long("t") != local.long("t") -> if (remote.long("t") > local.long("t")) remote else local
        else -> if (remote.long("wc") > local.long("wc")) remote else local
    }

    /* ── sd: 학습일(기기별) ── */
    fun sdKey(epochDay: Long, deviceId: String) = "$epochDay|$deviceId"
    fun sd(t: Long, solved: Int, correct: Int, ms: Long): Map<String, Any?> =
        mapOf("t" to t, "s" to solved.toLong(), "c" to correct.toLong(), "ms" to ms)

    /** 이 기기 학습일의 변경 판단용(t 제외) */
    fun sdBody(solved: Int, correct: Int, ms: Long): Map<String, Any?> = mapOf("s" to solved.toLong(), "c" to correct.toLong(), "ms" to ms)

    /* ── st: 학습 설정 ── */
    const val ST_KEY = "settings"
    fun st(t: Long, v: SyncedSettings): Map<String, Any?> = mapOf(
        "t" to t, "dg" to v.dailyGoal.toLong(), "gu" to v.goalUnlimited, "ri" to v.reviewIntervals, "rp" to v.reviewPreset, "ex" to v.examDate,
    )

    fun stValue(r: Map<String, Any?>): SyncedSettings = SyncedSettings.of(
        r.int("dg").takeIf { it > 0 } ?: 30, r.bool("gu"), r.str("ri").ifEmpty { "1,3,7,14,30,60" }, r.str("rp").ifEmpty { "STANDARD" }, r.str("ex"),
    )
}

package com.cpaconceptlab.study.sync

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.cpaconceptlab.study.data.local.AppDatabase
import com.cpaconceptlab.study.data.local.ConceptProgressEntity
import com.cpaconceptlab.study.data.local.QuestionProgressEntity
import com.cpaconceptlab.study.data.local.StudyDayEntity
import com.cpaconceptlab.study.data.local.WrongNoteEntity
import com.cpaconceptlab.study.data.repository.SettingsRepository
import com.cpaconceptlab.study.data.repository.StudyRepository
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * 실제 Firebase 에뮬레이터(Auth + Firestore + 보안 규칙)에 앱 동기화 엔진 2대(휴대폰 A·B)와
 * PC 버전 형식의 쓰기를 붙여 본다. 에뮬레이터가 있을 때만 실행:
 *   cd cpa-concept-lab-web && npx firebase emulators:exec --only auth,firestore --project demo-cpa-concept-lab \
 *     "cd ../cpa-concept-lab && ./gradlew :app:testDebugUnitTest --tests '*SyncEmulatorTest' -PsyncEmulator=127.0.0.1"
 */
@RunWith(RobolectricTestRunner::class)
class SyncEmulatorTest {
    private val host: String? = System.getProperty("syncEmulator")?.takeIf { it.isNotBlank() }
    private lateinit var ctx: Context
    private val dbs = mutableListOf<AppDatabase>()
    private val api by lazy { FirebaseRest(FirebaseRest.Endpoints.emulator("demo-cpa-concept-lab", host!!)) }
    private val run = System.nanoTime().toString(36)

    @Before fun setUp() {
        assumeTrue("Firebase 에뮬레이터 없음(-PsyncEmulator 미지정) — 건너뜀", host != null)
        ctx = ApplicationProvider.getApplicationContext()
    }

    @After fun tearDown() { dbs.forEach { it.close() } }

    private class Device(val db: AppDatabase, val engine: SyncEngine) { val dao get() = db.progressDao() }

    private fun device(name: String): Device {
        val db = Room.inMemoryDatabaseBuilder(ctx, AppDatabase::class.java).allowMainThreadQueries().build().also { dbs += it }
        val engine = SyncEngine(
            db = db, study = StudyRepository(db), settings = SettingsRepository(ctx), api = api,
            auth = ctx.getSharedPreferences("auth-$name-$run", Context.MODE_PRIVATE),
            device = ctx.getSharedPreferences("dev-$name-$run", Context.MODE_PRIVATE),
            conceptIds = { emptyList() },
        )
        return Device(db, engine)
    }

    /** 에뮬레이터는 서명 없는 JSON 을 구글 ID 토큰으로 받는다 */
    private fun googleToken(sub: String) = """{"sub":"$sub","email":"$sub@example.com","email_verified":true,"name":"$sub"}"""

    private fun qp(qid: String, mode: String, at: Long, ok: Boolean) =
        QuestionProgressEntity(qid, mode, at, 1, if (ok) 1 else 0, if (ok) 0 else 1, if (ok) 1 else 0, at, ok, 3000, if (ok) 1 else 0, at + 86_400_000, 0.5)

    @Test fun phoneAndPcRecordsMergeThroughFirestore() = runBlocking<Unit> {
        val user = "and-$run"
        val a = device("A"); val b = device("B")

        // 로그인 전 각자 학습
        a.dao.upsertQuestionProgress(qp("Q1", "BASIC", 1_000, false))
        a.dao.upsertWrongNote(WrongNoteEntity("Q1", "BASIC", "오답", 1, 1_000, 1_000, false, null))
        a.dao.upsertConceptProgress(ConceptProgressEntity("A01", 900, 1_000, 1, 1, 0, 0, 0, "BASIC_PRACTICING", null, true, "A 메모", 1_100))
        a.dao.upsertStudyDay(StudyDayEntity(20500, 1, 0, 3000))
        b.dao.upsertQuestionProgress(qp("Q2", "ADVANCED", 2_000, true))
        b.dao.upsertStudyDay(StudyDayEntity(20500, 2, 2, 5000))

        a.engine.signIn(googleToken(user))
        assertEquals(SyncEngine.Phase.SYNCED, a.engine.state.value.phase)
        b.engine.signIn(googleToken(user))
        assertEquals(b.engine.state.value.message, SyncEngine.Phase.SYNCED, b.engine.state.value.phase)
        // B 는 A 기록을 받았다
        assertNotNull(b.dao.questionProgress("Q1", "BASIC"))
        assertEquals("A 메모", b.dao.conceptProgress("A01")!!.memo)
        assertEquals(1, b.dao.allWrongNotes().size)
        // A 는 다음 동기화에서 B 기록을 받는다
        assertTrue(a.engine.sync())
        assertNotNull(a.dao.questionProgress("Q2", "ADVANCED"))
        // 학습일: 기기별로 따로 두고 하루 합계는 합산(A 1 + B 2)
        assertEquals(3, StudyRepository(a.db).currentSnapshot().studyDays.single().solvedCount)
        assertEquals(3, StudyRepository(b.db).currentSnapshot().studyDays.single().solvedCount)

        // 같은 내용이면 다시 보내지 않는다(달라진 것만 전송)
        assertTrue(a.engine.sync())
        assertEquals("동기화됨", a.engine.state.value.message)

        // A 에서 오답을 맞힘 → B 오답노트 해결
        a.dao.upsertQuestionProgress(qp("Q1", "BASIC", 5_000, true).copy(totalAttempts = 2))
        a.dao.upsertWrongNote(WrongNoteEntity("Q1", "BASIC", "오답", 1, 1_000, 1_000, true, 5_000))
        assertTrue(a.engine.sync()); assertTrue(b.engine.sync())
        assertTrue(b.dao.wrongNote("Q1", "BASIC")!!.isResolved)
        assertEquals(2, b.dao.questionProgress("Q1", "BASIC")!!.totalAttempts)

        // PC 버전(웹 SDK)이 쓴 것과 같은 형식: m 이 정수 1, 학습일은 PC 기기 ID
        val uid = a.engine.let { api.signInWithGoogle(googleToken(user), System.currentTimeMillis()) }
        val pcQp = mapOf("t" to 9_000L, "fa" to 9_000L, "ta" to 1L, "ca" to 1L, "wa" to 0L, "sk" to 1L, "lc" to true, "rm" to 4000L, "sg" to 1L, "nr" to 99_000L, "m" to 1L)
        api.commit(listOf(
            api.mergeRecordsWrite("users/${uid.uid}/shards/${SyncFormat.shardOf("qp", "Q3|ADVANCED")}", mapOf("Q3|ADVANCED" to pcQp)),
            api.mergeRecordsWrite("users/${uid.uid}/shards/sd0", mapOf("20500|pc-browser" to mapOf("t" to 9_000L, "s" to 4L, "c" to 3L, "ms" to 7000L))),
        ), uid.idToken)
        assertTrue(b.engine.sync())
        assertEquals(1.0, b.dao.questionProgress("Q3", "ADVANCED")!!.mastery, 0.0)
        assertEquals(7, StudyRepository(b.db).currentSnapshot().studyDays.single().solvedCount)

        // 문서 형식(PC 가 읽는 모양): u = 서버 시각, r = 레코드 맵
        val docs = api.query("users/${uid.uid}", "shards", null, uid.idToken)
        assertTrue(docs.all { (it.fields["u"] as Long) > 0 && it.fields["r"] is Map<*, *> })
        assertTrue(docs.map { it.id }.containsAll(listOf("sd0", SyncFormat.shardOf("cp", "A01"))))

        // 모든 기기에서 삭제
        a.engine.clearEverywhere()
        assertTrue(b.engine.sync())
        assertTrue(b.dao.allQuestionProgress().isEmpty() && b.dao.allWrongNotes().isEmpty())
        assertTrue(StudyRepository(b.db).currentSnapshot().studyDays.isEmpty())

        // 초기화 후 새 기록은 다시 동기화된다
        b.dao.upsertQuestionProgress(qp("Q9", "BASIC", 20_000, false))
        assertTrue(b.engine.sync()); assertTrue(a.engine.sync())
        assertNotNull(a.dao.questionProgress("Q9", "BASIC"))

        // 다른 계정으로 바꾸면 이 기기 기록을 비운다(이전 계정 기록은 클라우드에 남음)
        a.engine.signOut()
        a.engine.signIn(googleToken("$user-other"))
        assertNull(a.dao.questionProgress("Q9", "BASIC"))
        assertTrue(b.engine.sync())
        assertNotNull(b.dao.questionProgress("Q9", "BASIC"))

        // 다른 사람 데이터는 읽을 수 없다(보안 규칙)
        val other = api.signInWithGoogle(googleToken("intruder-$run"), System.currentTimeMillis())
        val denied = runCatching { api.query("users/${uid.uid}", "shards", null, other.idToken) }.exceptionOrNull()
        assertTrue(denied is FirebaseRest.HttpError && denied.code == 403)

        // 클라우드 데이터 삭제 → 로그아웃, 기기 기록은 남음
        b.engine.deleteCloudData()
        assertTrue(!b.engine.signedIn)
        assertNotNull(b.dao.questionProgress("Q9", "BASIC"))
        assertTrue(api.query("users/${uid.uid}", "shards", null, uid.idToken).isEmpty())
    }
}

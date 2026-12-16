package com.cpaconceptlab.study.sync

import com.cpaconceptlab.study.data.local.ConceptProgressEntity
import com.cpaconceptlab.study.data.local.QuestionProgressEntity
import com.cpaconceptlab.study.data.local.WrongNoteEntity
import com.cpaconceptlab.study.data.repository.SyncedSettings
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** docs/SYNC.md 테스트 벡터·병합 규칙. PC 버전 src/sync/format.test.ts 와 같은 값을 검사한다. */
class SyncFormatTest {
    @Test fun fnvVectorsMatchSpecAndPcVersion() {
        assertEquals(2166136261L, SyncFormat.fnv1a(""))
        assertEquals(3826002220L, SyncFormat.fnv1a("a"))
        assertEquals(2846466072L, SyncFormat.fnv1a("IA099-Q01|BASIC"))
        assertEquals(268388811L, SyncFormat.fnv1a("M001"))
        assertEquals(3844529545L, SyncFormat.fnv1a("LD045-Q01|ADVANCED"))
        assertEquals(1523434814L, SyncFormat.fnv1a("20500|3f2a"))
        assertEquals("qp24", SyncFormat.shardOf("qp", "IA099-Q01|BASIC"))
        assertEquals("cp3", SyncFormat.shardOf("cp", "M001"))
        assertEquals("qp9", SyncFormat.shardOf("qp", "LD045-Q01|ADVANCED"))
        assertEquals("wn1", SyncFormat.shardOf("wn", "LD045-Q01|ADVANCED"))
        assertEquals("sd0", SyncFormat.shardOf("sd", "20500|3f2a"))
        assertEquals("st0", SyncFormat.shardOf("st", "settings"))
        // 한글 키(UTF-8 바이트 기준)
        assertTrue(SyncFormat.fnv1a("개념") in 0..0xffffffffL)
    }

    private val qpA = QuestionProgressEntity("Q1", "BASIC", 100, 3, 2, 1, 1, 500, true, 9000, 2, 99_000, 0.7)

    @Test fun recordsRoundTripThroughEntities() {
        assertEquals(qpA, SyncFormat.qpEntity("Q1|BASIC", SyncFormat.qp(qpA)))
        val cp = ConceptProgressEntity("A01", 10, 20, 2, 3, 2, 1, 1, "ADVANCED_MASTERED", 999, true, "메모", 30)
        assertEquals(cp, SyncFormat.cpEntity("A01", SyncFormat.cp(cp)))
        assertEquals(30L, SyncFormat.cp(cp)["t"])
        val wn = WrongNoteEntity("Q1", "ADVANCED", "오답", 2, 10, 50, true, 70)
        assertEquals(wn, SyncFormat.wnEntity("Q1|ADVANCED", SyncFormat.wn(wn)))
        assertEquals(70L, SyncFormat.wn(wn)["t"])
        val st = SyncedSettings.of(77, false, "1,2,4", "CUSTOM", "2027-02-28")
        assertEquals(st, SyncFormat.stValue(SyncFormat.st(5, st)))
    }

    @Test fun qpAndWnUseLastWriterThenAttempts() {
        val a = SyncFormat.qp(qpA)
        val later = SyncFormat.qp(qpA.copy(lastAnsweredAt = 600, totalAttempts = 1))
        assertEquals(later, SyncFormat.mergeQp(a, later))
        assertEquals(later, SyncFormat.mergeQp(later, a))
        val sameTimeMore = SyncFormat.qp(qpA.copy(totalAttempts = 9))
        assertEquals(sameTimeMore, SyncFormat.mergeQp(a, sameTimeMore))
        val w1 = SyncFormat.wn(WrongNoteEntity("Q", "BASIC", "x", 1, 10, 10, false, null))
        val w2 = SyncFormat.wn(WrongNoteEntity("Q", "BASIC", "x", 1, 10, 10, true, 20))
        assertEquals(w2, SyncFormat.mergeWn(w1, w2))
    }

    @Test fun cpMergeKeepsCompletionFromBothDevices() {
        // 휴대폰: 열람 + 기본 정답 / PC: 심화 정답 + 북마크(나중에)
        val phone = SyncFormat.cp(ConceptProgressEntity("A01", 100, 200, 1, 2, 1, 0, 0, "BASIC_PRACTICING", 5000, false, "폰 메모", 150))
        val pc = SyncFormat.cp(ConceptProgressEntity("A01", 120, 300, 0, 0, 0, 1, 1, "ADVANCED_PRACTICING", 7000, true, "PC 메모", 250))
        val m = SyncFormat.cpEntity("A01", SyncFormat.mergeCp(phone, pc))
        assertEquals(100L, m.firstStudiedAt); assertEquals(300L, m.lastStudiedAt)
        assertEquals(1, m.viewCount); assertEquals(1, m.basicCorrectCount); assertEquals(1, m.advancedCorrectCount)
        assertEquals("ADVANCED_PRACTICING", m.masteryLevel); assertEquals(7000L, m.nextReviewAt)
        assertTrue(m.isBookmarked); assertEquals("PC 메모", m.memo); assertEquals(250L, m.editedAt)
        assertEquals(SyncFormat.mergeCp(phone, pc), SyncFormat.mergeCp(pc, phone)) // 순서와 무관
        assertTrue(SyncFormat.isEmptyCp(ConceptProgressEntity("X", null, null, 0, 0, 0, 0, 0, "NOT_STARTED", null, false)))
    }

    @Test fun fingerprintIgnoresKeyOrderAndWebNumberStyle() {
        val a = mapOf<String, Any?>("t" to 5L, "m" to 1.0, "x" to null)
        val b = linkedMapOf<String, Any?>("x" to null, "m" to 1L, "t" to 5L) // 웹은 1.0 을 정수로 보낸다
        assertEquals(SyncFormat.fingerprint(a), SyncFormat.fingerprint(b))
        assertNotEquals(SyncFormat.fingerprint(a), SyncFormat.fingerprint(a + ("t" to 6L)))
        assertNotEquals(SyncFormat.fingerprint(mapOf("s" to "1")), SyncFormat.fingerprint(mapOf("s" to 1L)))
    }

    @Test fun firestoreValuesAndFieldPaths() {
        val rec = SyncFormat.qp(qpA)
        val v = FirebaseRest.value(rec)
        assertEquals("\"500\"", v["mapValue"]!!.jsonObject["fields"]!!.jsonObject["t"]!!.jsonObject["integerValue"].toString())
        @Suppress("UNCHECKED_CAST")
        val back = FirebaseRest.parse(Json.parseToJsonElement(v.toString()).jsonObject) as Map<String, Any?>
        assertEquals(qpA, SyncFormat.qpEntity("Q1|BASIC", back))
        assertEquals("`IA099-Q01|BASIC`", FirebaseRest.quote("IA099-Q01|BASIC"))
        assertEquals("`a\\`b`", FirebaseRest.quote("a`b"))
        assertEquals(1797410560296L, FirebaseRest.parse(Json.parseToJsonElement("""{"timestampValue":"2026-12-16T08:42:40.296712Z"}""").jsonObject))
        assertFalse(FirebaseRest.parse(Json.parseToJsonElement("""{"booleanValue":false}""").jsonObject) as Boolean)
    }
}

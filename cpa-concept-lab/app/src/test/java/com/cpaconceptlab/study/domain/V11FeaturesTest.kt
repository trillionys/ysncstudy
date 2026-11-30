package com.cpaconceptlab.study.domain

import com.cpaconceptlab.study.TestContent
import com.cpaconceptlab.study.data.local.ConceptProgressEntity
import com.cpaconceptlab.study.data.repository.ExamDate
import com.cpaconceptlab.study.data.repository.UserSettings
import com.cpaconceptlab.study.data.repository.UserSnapshot
import com.cpaconceptlab.study.domain.model.QuizScope
import com.cpaconceptlab.study.domain.model.ScopeType
import com.cpaconceptlab.study.domain.usecase.ConceptSearch
import com.cpaconceptlab.study.notify.StudyReminder
import com.cpaconceptlab.study.ui.quiz.QuizViewModel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

/** v1.1 고객 편의 기능: 통합 검색, D-day, 북마크 출제, 학습 알림, 최근 검색어 */
class V11FeaturesTest {
    private val content = TestContent.snapshot
    private val pool = content.concepts

    @Test fun searchFindsByNameInitialsEnglishAndCode() {
        assertEquals("IA099", ConceptSearch.search(pool, "금융상품의 유효이자율").first().concept.id)
        // 띄어쓰기를 무시한다
        assertTrue(ConceptSearch.search(pool, "유효 이자율").any { it.concept.id == "IA099" })
        // 초성 검색: ㄱㅁㅅㅅ → 감모손실
        assertTrue(ConceptSearch.isChosungQuery("ㄱㅁㅅㅅ"))
        assertFalse(ConceptSearch.isChosungQuery("감모"))
        assertTrue(ConceptSearch.search(pool, "ㄱㅁㅅㅅ").any { it.concept.id == "M001" })
        // 영문·코드
        assertTrue(ConceptSearch.search(pool, "Lease liability").any { it.concept.id == "IA203" })
        assertEquals("IA203", ConceptSearch.search(pool, "ia203").first().concept.id)
        // 이름이 일치하는 개념이 정의 본문에만 단어가 있는 개념보다 먼저 나온다
        val hits = ConceptSearch.search(pool, "감모손실")
        assertTrue(hits.first().score <= 2)
        assertTrue(hits.zipWithNext().all { (a, b) -> a.score <= b.score })
        assertTrue(ConceptSearch.search(pool, "   ").isEmpty())
        assertTrue(ConceptSearch.search(pool, "ㅋㅋㅋㅋㅋㅋㅋ").isEmpty())
    }

    @Test fun examCountdownAndPace() {
        val exam = LocalDate.of(2027, 2, 28)
        assertEquals(30L, ExamDate.daysLeft(exam, LocalDate.of(2027, 1, 29)))
        assertEquals("D-30", ExamDate.label(30)); assertEquals("D-DAY", ExamDate.label(0)); assertEquals("D+3", ExamDate.label(-3))
        assertEquals(34, ExamDate.conceptsPerDay(1000, 30))   // 1000/30 = 33.3 → 올림 34
        assertNull(ExamDate.conceptsPerDay(1000, 0))
        assertNull(ExamDate.conceptsPerDay(0, 30))
        assertNull(ExamDate.parse("2027-13-01"))
        assertEquals(exam, ExamDate.parse(" 2027-02-28 "))
    }

    @Test fun bookmarkScopeUsesOnlyBookmarkedConcepts() {
        fun cp(id: String, mark: Boolean) = ConceptProgressEntity(id, 1, 2, 1, 0, 0, 0, 0, "STARTED", null, mark)
        val user = UserSnapshot(emptyList(), listOf(cp("M001", true), cp("IA099", true), cp("IA203", false)), emptyList(), emptyList())
        val qs = QuizViewModel.candidatesFor(QuizScope(ScopeType.BOOKMARK), content, user, 0)
        assertTrue(qs.isNotEmpty())
        assertEquals(setOf("M001", "IA099"), qs.map { it.primaryConceptId }.toSet())
        assertTrue(QuizViewModel.candidatesFor(QuizScope(ScopeType.BOOKMARK), content, UserSnapshot.EMPTY, 0).isEmpty())
        // 범위 인코딩이 유지된다(마지막 범위 저장·복원)
        assertEquals(ScopeType.BOOKMARK, QuizScope.decode(QuizScope(ScopeType.BOOKMARK).encode()).type)
    }

    @Test fun reminderTimingAndMessage() {
        val now = LocalDateTime.of(2026, 12, 1, 20, 30)
        assertEquals(LocalDateTime.of(2026, 12, 1, 21, 0), StudyReminder.nextTrigger(now, 21, 0))
        assertEquals(LocalDateTime.of(2026, 12, 2, 20, 0), StudyReminder.nextTrigger(now, 20, 0))
        assertEquals(LocalDateTime.of(2026, 12, 2, 20, 30), StudyReminder.nextTrigger(now, 20, 30))   // 같은 시각이면 다음 날
        // 목표를 채웠으면 알리지 않는다
        assertNull(StudyReminder.message(due = 5, solvedToday = 30, goal = 30, unlimited = false))
        val (t, b) = StudyReminder.message(due = 12, solvedToday = 10, goal = 30, unlimited = false)!!
        assertTrue(t.contains("12개")); assertTrue(b.contains("20문제 남았어요"))
        val (t2, _) = StudyReminder.message(due = 0, solvedToday = 0, goal = 30, unlimited = false)!!
        assertTrue(t2.contains("학습 시간"))
        // 무제한 학습은 목표 달성 개념이 없어 항상 알린다
        assertTrue(StudyReminder.message(due = 0, solvedToday = 500, goal = 30, unlimited = true) != null)
    }

    @Test fun recentSearchesAreDedupedAndCapped() {
        var s = UserSettings()
        listOf("리스", "감모", "리스", "  ", "유효이자율").forEach { s = s.withSearch(it) }
        assertEquals(listOf("유효이자율", "리스", "감모"), s.recentSearchList)
        repeat(12) { s = s.withSearch("검색$it") }
        assertEquals(8, s.recentSearchList.size)
        assertEquals("검색11", s.recentSearchList.first())
    }
}

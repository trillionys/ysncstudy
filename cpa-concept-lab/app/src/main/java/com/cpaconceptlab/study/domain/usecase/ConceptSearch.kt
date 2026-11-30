package com.cpaconceptlab.study.domain.usecase

import com.cpaconceptlab.study.data.local.ConceptEntity
import com.cpaconceptlab.study.utils.Chosung
import java.text.Normalizer

/**
 * v1.1 통합 개념 검색.
 * 이름·영문명·개념 코드·초성(예: ㅇㅎㅇㅈㅇ → 유효이자율)·정의 본문에서 찾고, 공백은 무시한다.
 * 점수가 낮을수록 위에 보인다: 코드/이름 일치 < 이름 시작 < 이름 포함 < 초성 < 영문 < 정의 본문.
 */
object ConceptSearch {
    data class Hit(val concept: ConceptEntity, val score: Int)

    private fun norm(s: String) = Normalizer.normalize(s, Normalizer.Form.NFC).lowercase().replace(Regex("\\s+"), "")

    /** 문자열의 초성 표기(한글 음절만 초성으로, 나머지는 그대로) */
    fun initials(s: String): String = buildString { for (c in norm(s)) append(Chosung.choseongOf(c) ?: c) }

    /** 입력이 초성(ㄱ~ㅎ)과 공백·숫자로만 되어 있는지 */
    fun isChosungQuery(q: String): Boolean {
        val t = norm(q)
        return t.isNotEmpty() && t.any { it in 'ㄱ'..'ㅎ' } && t.all { it in 'ㄱ'..'ㅎ' || it.isDigit() }
    }

    fun search(concepts: List<ConceptEntity>, query: String, limit: Int = 80): List<Hit> {
        val q = norm(query)
        if (q.isEmpty()) return emptyList()
        val cho = isChosungQuery(query)
        val hits = concepts.mapNotNull { c ->
            val name = norm(c.koreanName)
            val score = when {
                c.id.lowercase() == q || name == q -> 0
                name.startsWith(q) -> 1
                name.contains(q) -> 2
                cho && initials(c.koreanName).contains(q) -> 3
                q.length >= 2 && norm(c.englishName).contains(q) -> 4
                q.length >= 2 && c.id.lowercase().startsWith(q) -> 4
                q.length >= 2 && !cho && norm(c.definition).contains(q) -> 5
                else -> null
            } ?: return@mapNotNull null
            Hit(c, score)
        }
        return hits.sortedWith(compareBy<Hit> { it.score }.thenBy { it.concept.koreanName.length }.thenBy { it.concept.sortOrder }).take(limit)
    }
}

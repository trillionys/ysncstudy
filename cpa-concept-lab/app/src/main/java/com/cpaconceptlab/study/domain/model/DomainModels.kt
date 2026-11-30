package com.cpaconceptlab.study.domain.model

import java.time.LocalDate

enum class QuizMode(val label: String, val description: String) {
    BASIC("기본", "초성 힌트 제공"),
    ADVANCED("심화", "힌트 없음");

    companion object {
        fun of(name: String?): QuizMode = entries.firstOrNull { it.name == name } ?: BASIC
    }
}

/** 출제 범위 */
enum class ScopeType(val label: String) {
    ALL("전체 범위"),
    PART("학습 파트"),
    CHAPTER("대단원"),
    SECTION("중단원"),
    CONCEPT("특정 개념"),
    EXAM("기출 출제범위"),
    UNSTUDIED("미학습 개념"),
    WRONG("오답 개념"),
    WEAK("취약 개념"),
    RECENT("최근 추가 개념"),
    DUE("복습 예정"),
    MOCK("랜덤 모의테스트"),
    /** v4: 과목 하나의 전체 개념 균등학습(id = subjectId) */
    SUBJECT("과목별 개념 균등학습"),
    /** v4: 공고 출제비중에 맞춘 실전 모의(id = subjectId, 기업법 40문항·100점) */
    WEIGHTED("CPA 실전 비중 모의"),
    QUESTION("선택 문항 다시 풀기"),
    /** v1.1: 북마크한 개념의 문제 */
    BOOKMARK("북마크 개념");

    companion object {
        fun of(name: String?): ScopeType = entries.firstOrNull { it.name == name } ?: ALL
    }
}

/** 문항 형식 필터. v1.0.7: 단원별 학습에서 고를 수 있도록 세분화(OX 형식은 없다). */
enum class QuestionKind(val label: String) {
    ALL("모든 유형"),
    BLANK("빈칸만"),
    CALC("계산형"),
    OPTIONS("선택·매칭·분류"),
    /** 초성 힌트가 있는 빈칸 — 기본 모드로 출제 */
    CHOSUNG("초성 빈칸"),
    /** 힌트 없는 빈칸 — 심화 모드로 출제 */
    PLAIN("일반 빈칸"),
    /** 숫자·기간 등 짧게 답하는 단답형 */
    SHORT("단답형"),
    CHOICE("4지선다"),
    MATCHING("매칭형"),
    CLASSIFY("분류형"),
    ORDER("순서 배열형");

    companion object {
        fun of(name: String?): QuestionKind = entries.firstOrNull { it.name == name } ?: ALL
    }
}

/**
 * 난이도 묶음(문항 difficulty 1~5 와 연결). 초성 힌트 여부(모드)와는 별개다.
 *  쉬움 = Level 1(정의·핵심 용어·기본 공식) / 보통 = Level 2(비교·간단 사례·기본 계산)
 *  어려움 = Level 3(여러 개념 연결·예외 판단·응용) / 실전 = Level 4~5(복합 조건·다단계 계산, 문항별 시간 표시)
 */
enum class Difficulty(val label: String, val min: Int, val max: Int, val description: String) {
    ALL("전체 난이도", 1, 5, "선택한 범위의 모든 난이도를 골고루"),
    EASY("쉬움", 1, 1, "정의·핵심 용어·기본 공식·단일 개념"),
    MEDIUM("보통", 2, 2, "유사 개념 비교·간단한 사례·기본 계산"),
    HARD("어려움", 3, 3, "여러 개념 연결·예외 판단·회계처리 응용"),
    EXAM("실전", 4, 5, "CPA 객관식 수준의 복합 조건·계산 응용(시간 측정)");

    companion object {
        fun of(name: String?): Difficulty = entries.firstOrNull { it.name == name } ?: ALL
        fun ofRange(min: Int, max: Int): Difficulty? = entries.firstOrNull { it.min == min && it.max == max }
    }
}

/**
 * 출제 범위 + 필터(난이도 범위, 문항 형식).
 * 인코딩: "TYPE[:id][~min-max~KIND]" — 필터가 기본값이면 기존(v1·v2) 형식과 같다.
 */
data class QuizScope(
    val type: ScopeType,
    val id: String? = null,
    val minLevel: Int = 1,
    val maxLevel: Int = 5,
    val kind: QuestionKind = QuestionKind.ALL,
) {
    val hasFilter: Boolean get() = minLevel != 1 || maxLevel != 5 || kind != QuestionKind.ALL

    fun encode(): String {
        val base = if (id == null) type.name else "${type.name}:$id"
        return if (hasFilter) "$base~$minLevel-$maxLevel~${kind.name}" else base
    }

    fun levelLabel(): String = if (minLevel == 1 && maxLevel == 5) "전체 난이도" else if (minLevel == maxLevel) "Level $minLevel" else "Level $minLevel~$maxLevel"

    companion object {
        fun decode(s: String?): QuizScope {
            if (s.isNullOrBlank()) return QuizScope(ScopeType.ALL)
            val segs = s.split("~")
            val parts = segs[0].split(":", limit = 2)
            val type = ScopeType.of(parts[0])
            val id = parts.getOrNull(1)?.takeIf { it.isNotBlank() }
            val lv = segs.getOrNull(1)?.split("-")?.mapNotNull { it.toIntOrNull() }
            val min = lv?.getOrNull(0)?.coerceIn(1, 5) ?: 1
            val max = lv?.getOrNull(1)?.coerceIn(min, 5) ?: 5
            return QuizScope(type, id, min, max, QuestionKind.of(segs.getOrNull(2)))
        }
    }
}

/** 개념 숙달 단계 */
enum class MasteryLevel(val label: String, val score: Double) {
    NOT_STARTED("미학습", 0.0),
    STARTED("학습 시작", 0.1),
    BASIC_PRACTICING("기본문제 연습 중", 0.3),
    BASIC_MASTERED("기본문제 숙달", 0.5),
    ADVANCED_PRACTICING("심화문제 연습 중", 0.65),
    ADVANCED_MASTERED("심화문제 숙달", 0.85),
    REVIEW_NEEDED("복습 필요", 0.4),
    FULL_MASTERY("완전 숙달", 1.0);

    companion object {
        fun of(name: String?): MasteryLevel = entries.firstOrNull { it.name == name } ?: NOT_STARTED
    }
}

/** 단원 상태 분류(통계용) */
enum class ChapterStatus(val label: String) { NOT_STARTED("미학습"), LEARNING("학습 중"), REVIEW("복습 필요"), MASTERED("숙달") }

/** 기준 적용 상태 표시 */
enum class StandardStatus(val label: String) {
    CURRENT("현재 기준"),
    UPCOMING("시행 예정 기준"),
    HISTORICAL("과거 기준"),
}

object StandardStatusResolver {
    /**
     * effectiveFrom/effectiveTo/isHistorical 로 현재 기준·과거 기준·시행 예정 기준을 판정한다.
     * '개정사항 확인 필요' 표시는 requiresReview 플래그로 별도 표시한다.
     */
    fun resolve(effectiveFrom: String?, effectiveTo: String?, isHistorical: Boolean, today: LocalDate): StandardStatus {
        if (isHistorical) return StandardStatus.HISTORICAL
        val to = effectiveTo?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        if (to != null && today.isAfter(to)) return StandardStatus.HISTORICAL
        val from = effectiveFrom?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        if (from != null && today.isBefore(from)) return StandardStatus.UPCOMING
        return StandardStatus.CURRENT
    }
}

/**
 * 기업법 조문·개념의 시험 적용 구분.
 *  APPLIES_2027 [2027년 적용 기준] / CURRENT_LAW [현재 기준] / ANSWER_CHANGED [개정으로 정답 변경] / PAST [과거 기출 기준] / NOT_IN_FORCE [미시행 개정] / CHECK_DATE [시행일 확인 필요]
 */
enum class LawApplicability(val label: String) {
    APPLIES_2027("[2027년 적용 기준]"),
    /** 조회일 현행 법률 기준. 2027 시험 적용 기준일이 확정되지 않은 세법 개념에 쓴다 */
    CURRENT_LAW("[현재 기준]"),
    /** 개정으로 정답이 바뀐 이전 문항·개념 */
    ANSWER_CHANGED("[개정으로 정답 변경]"),
    PAST("[과거 기출 기준]"),
    NOT_IN_FORCE("[미시행 개정]"),
    CHECK_DATE("[시행일 확인 필요]");

    companion object {
        fun of(code: String?): LawApplicability? = entries.firstOrNull { it.name == code }

        /**
         * 시행일·폐지일과 기준일(시험 기준일)로 적용 구분을 판정한다.
         * 시행일을 확인하지 못했으면(null·형식 오류·verified=false) CHECK_DATE 로 둔다. 추측으로 적용 기준을 정하지 않는다.
         */
        fun classify(effectiveDate: String?, repealedDate: String?, referenceDate: LocalDate, verified: Boolean = true): LawApplicability {
            val from = effectiveDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
            if (!verified || from == null) return CHECK_DATE
            val to = repealedDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
            if (to != null && !referenceDate.isBefore(to)) return PAST
            if (referenceDate.isBefore(from)) return NOT_IN_FORCE
            return APPLIES_2027
        }
    }
}

/** 조문 커버리지 상태 */
enum class ArticleStatus(val label: String) {
    COMPLETED("학습 완료"),
    WRITING("학습 콘텐츠 작성 중"),
    INTEGRATED("관련 개념에 통합"),
    OUT_OF_SCOPE("시험범위 밖"),
    DELETED("삭제 조문"),
    NOT_IN_FORCE("미시행"),
    REVIEW_NEEDED("검토 필요");

    companion object {
        fun of(code: String?): ArticleStatus = entries.firstOrNull { it.name == code } ?: REVIEW_NEEDED
    }
}

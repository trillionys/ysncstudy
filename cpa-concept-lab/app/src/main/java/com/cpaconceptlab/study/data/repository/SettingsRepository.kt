package com.cpaconceptlab.study.data.repository

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.cpaconceptlab.study.domain.usecase.ReviewScheduler
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable

@Serializable
data class UserSettings(
    val fontScale: Float = 1.0f,
    val themeMode: String = "SYSTEM",
    val dailyGoal: Int = 30,
    val sessionSize: Int = 10,
    val reviewIntervals: String = DEFAULT_INTERVALS,
    val lastScope: String = "ALL",
    val lastMode: String = "BASIC",
    // v1.0.7
    /** 오늘의 문제 목표를 두지 않는 자유 학습 */
    val goalUnlimited: Boolean = false,
    /** FOCUS · STANDARD · RELAXED · CUSTOM */
    val reviewPreset: String = ReviewPreset.STANDARD.name,
    /** 단원별 문제풀이에서 마지막으로 고른 난이도·유형 */
    val lastDifficulty: String = "ALL",
    val lastKind: String = "ALL",
    /** 개념 화면에서 마지막으로 본 탭: SUMMARY · DETAIL */
    val lastConceptTab: String = "SUMMARY",
    /** 학습 콘텐츠 이용 안내 확인 여부(최초 실행 안내) */
    val noticeAcknowledged: Boolean = false,
    // v1.1
    /** 시험일(yyyy-MM-dd). 비어 있으면 D-day를 표시하지 않는다 */
    val examDate: String = "",
    /** 매일 학습 알림 */
    val reminderEnabled: Boolean = false,
    val reminderHour: Int = 21,
    val reminderMinute: Int = 0,
    /** 최근 검색어(최신순, 구분자 \u001F) */
    val recentSearches: String = "",
) {
    val recentSearchList: List<String> get() = recentSearches.split('\u001F').filter { it.isNotBlank() }
    fun withSearch(q: String): UserSettings {
        val t = q.trim()
        if (t.isEmpty()) return this
        return copy(recentSearches = (listOf(t) + recentSearchList.filter { it != t }).take(8).joinToString("\u001F"))
    }
    val intervals: List<Int> get() = ReviewScheduler.parse(reviewIntervals)
    fun synced() = SyncedSettings.of(dailyGoal.coerceIn(1, DailyGoal.MAX), goalUnlimited, reviewIntervals, ReviewPreset.of(reviewPreset).name, ExamDate.parse(examDate)?.toString() ?: "")
}

/** 복습 주기 추천 설정. 간격은 '직전 복습 후 며칠 뒤'(일). */
enum class ReviewPreset(val label: String, val description: String, val intervals: List<Int>) {
    FOCUS("집중 복습", "빠르게 반복하여 암기하고 싶을 때", listOf(1, 2, 4, 7, 14, 30)),
    STANDARD("표준 복습", "일반적인 장기기억 학습", listOf(1, 3, 7, 14, 30, 60)),
    RELAXED("여유 복습", "복습 횟수를 줄이고 긴 간격으로", listOf(2, 5, 10, 21, 45, 90)),
    CUSTOM("직접 설정", "복습 간격을 직접 정합니다", emptyList());

    companion object {
        fun of(name: String?): ReviewPreset = entries.firstOrNull { it.name == name } ?: STANDARD
        /** 저장된 간격이 프리셋과 같으면 그 프리셋, 아니면 직접 설정(기존 사용자 설정 보존) */
        fun detect(intervals: List<Int>): ReviewPreset = entries.firstOrNull { it != CUSTOM && it.intervals == intervals } ?: CUSTOM
    }
}

/** 오늘의 문제 목표 입력 검증: 양의 정수, 정수 오버플로·비정상 저장 방지를 위한 기술적 상한만 둔다(학습량 상한 아님). */
object DailyGoal {
    const val MAX = 100_000
    val QUICK = listOf(20, 50, 100, 150, 200, 300, 500, 1000)
    fun parse(text: String): Result<Int> {
        val t = text.trim().replace(",", "")
        val v = t.toLongOrNull() ?: return Result.failure(IllegalArgumentException("숫자만 입력해 주세요."))
        if (v < 1) return Result.failure(IllegalArgumentException("1문제 이상으로 입력해 주세요."))
        if (v > MAX) return Result.failure(IllegalArgumentException("${"%,d".format(MAX)}문제 이하로 입력해 주세요. 더 많이 풀려면 '무제한 학습'을 선택하세요."))
        return Result.success(v.toInt())
    }
}

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "user_settings")

class SettingsRepository(private val context: Context) {
    private object Keys {
        val FONT = floatPreferencesKey("font_scale")
        val THEME = stringPreferencesKey("theme_mode")
        val GOAL = intPreferencesKey("daily_goal")
        val SESSION = intPreferencesKey("session_size")
        val INTERVALS = stringPreferencesKey("review_intervals")
        val LAST_SCOPE = stringPreferencesKey("last_scope")
        val LAST_MODE = stringPreferencesKey("last_mode")
        val GOAL_UNLIMITED = androidx.datastore.preferences.core.booleanPreferencesKey("goal_unlimited")
        val PRESET = stringPreferencesKey("review_preset")
        val LAST_DIFF = stringPreferencesKey("last_difficulty")
        val LAST_KIND = stringPreferencesKey("last_kind")
        val LAST_TAB = stringPreferencesKey("last_concept_tab")
        val NOTICE = androidx.datastore.preferences.core.booleanPreferencesKey("notice_ack")
        val EXAM_DATE = stringPreferencesKey("exam_date")
        val REMINDER = androidx.datastore.preferences.core.booleanPreferencesKey("reminder_enabled")
        val REMINDER_H = intPreferencesKey("reminder_hour")
        val REMINDER_M = intPreferencesKey("reminder_minute")
        val RECENT_SEARCH = stringPreferencesKey("recent_searches")
        /** v1.2 동기화: 기기 간 공유 설정(목표·복습 주기·시험일)을 마지막으로 바꾼 시각 */
        val SYNC_T = androidx.datastore.preferences.core.longPreferencesKey("synced_settings_t")
    }

    val settings: Flow<UserSettings> = context.dataStore.data.map { p ->
        UserSettings(
            fontScale = p[Keys.FONT] ?: 1.0f,
            themeMode = p[Keys.THEME] ?: "SYSTEM",
            dailyGoal = p[Keys.GOAL] ?: 30,
            sessionSize = p[Keys.SESSION] ?: 10,
            // v1.0.2: 기본 간격에 60일 단계를 추가. 이전 기본값을 그대로 쓰던 사용자만 새 기본값으로 올리고, 직접 바꾼 간격은 유지한다.
            reviewIntervals = p[Keys.INTERVALS]?.takeIf { it != LEGACY_DEFAULT_INTERVALS } ?: DEFAULT_INTERVALS,
            lastScope = p[Keys.LAST_SCOPE] ?: "ALL",
            lastMode = p[Keys.LAST_MODE] ?: "BASIC",
            goalUnlimited = p[Keys.GOAL_UNLIMITED] ?: false,
            // 기존 사용자: 저장된 간격으로 프리셋을 추정해 설정을 그대로 유지한다
            reviewPreset = p[Keys.PRESET] ?: ReviewPreset.detect(
                ReviewScheduler.parse(p[Keys.INTERVALS]?.takeIf { it != LEGACY_DEFAULT_INTERVALS } ?: DEFAULT_INTERVALS),
            ).name,
            lastDifficulty = p[Keys.LAST_DIFF] ?: "ALL",
            lastKind = p[Keys.LAST_KIND] ?: "ALL",
            lastConceptTab = p[Keys.LAST_TAB] ?: "SUMMARY",
            noticeAcknowledged = p[Keys.NOTICE] ?: false,
            examDate = p[Keys.EXAM_DATE] ?: "",
            reminderEnabled = p[Keys.REMINDER] ?: false,
            reminderHour = p[Keys.REMINDER_H] ?: 21,
            reminderMinute = p[Keys.REMINDER_M] ?: 0,
            recentSearches = p[Keys.RECENT_SEARCH] ?: "",
        )
    }

    suspend fun current(): UserSettings = settings.first()

    suspend fun update(transform: (UserSettings) -> UserSettings) {
        val next = transform(current())
        write(next)
    }

    suspend fun write(s: UserSettings) {
        val before = current().synced()
        context.dataStore.edit { p ->
            p[Keys.FONT] = s.fontScale.coerceIn(0.8f, 1.6f)
            p[Keys.THEME] = s.themeMode
            p[Keys.GOAL] = s.dailyGoal.coerceIn(1, DailyGoal.MAX)   // v1.0.7: 150·300 상한 제거(기술적 상한만)
            p[Keys.SESSION] = s.sessionSize.coerceIn(5, 100)
            p[Keys.INTERVALS] = ReviewScheduler.parse(s.reviewIntervals).joinToString(",")
            p[Keys.LAST_SCOPE] = s.lastScope
            p[Keys.LAST_MODE] = s.lastMode
            p[Keys.GOAL_UNLIMITED] = s.goalUnlimited
            p[Keys.PRESET] = ReviewPreset.of(s.reviewPreset).name
            p[Keys.LAST_DIFF] = s.lastDifficulty
            p[Keys.LAST_KIND] = s.lastKind
            p[Keys.LAST_TAB] = s.lastConceptTab
            p[Keys.NOTICE] = s.noticeAcknowledged
            p[Keys.EXAM_DATE] = ExamDate.parse(s.examDate)?.toString() ?: ""
            p[Keys.REMINDER] = s.reminderEnabled
            p[Keys.REMINDER_H] = s.reminderHour.coerceIn(0, 23)
            p[Keys.REMINDER_M] = s.reminderMinute.coerceIn(0, 59)
            p[Keys.RECENT_SEARCH] = s.recentSearches
            val after = SyncedSettings.of(p[Keys.GOAL]!!, p[Keys.GOAL_UNLIMITED]!!, p[Keys.INTERVALS]!!, p[Keys.PRESET]!!, p[Keys.EXAM_DATE]!!)
            // 기기 간 공유 설정이 실제로 바뀐 경우에만 시각을 올린다(글자 크기 등은 동기화 대상 아님)
            if (after != before) p[Keys.SYNC_T] = maxOf(System.currentTimeMillis(), (p[Keys.SYNC_T] ?: 0L) + 1)
        }
    }

    /** 동기화하는 설정(docs/SYNC.md 의 st 레코드). t = 0 이면 한 번도 바꾸지 않은 기본값 */
    suspend fun synced(): Pair<Long, SyncedSettings> {
        val p = context.dataStore.data.first()
        return (p[Keys.SYNC_T] ?: 0L) to current().synced()
    }

    /** 다른 기기에서 받은 설정 적용(받은 시각을 그대로 둬서 다시 보내지 않는다) */
    suspend fun applySynced(t: Long, v: SyncedSettings) {
        context.dataStore.edit { p ->
            p[Keys.GOAL] = v.dailyGoal.coerceIn(1, DailyGoal.MAX)
            p[Keys.GOAL_UNLIMITED] = v.goalUnlimited
            p[Keys.INTERVALS] = ReviewScheduler.parse(v.reviewIntervals).joinToString(",")
            p[Keys.PRESET] = ReviewPreset.of(v.reviewPreset).name
            p[Keys.EXAM_DATE] = ExamDate.parse(v.examDate)?.toString() ?: ""
            p[Keys.SYNC_T] = t
        }
    }
}

data class SyncedSettings(val dailyGoal: Int, val goalUnlimited: Boolean, val reviewIntervals: String, val reviewPreset: String, val examDate: String) {
    companion object {
        fun of(goal: Int, unlimited: Boolean, intervals: String, preset: String, exam: String) =
            SyncedSettings(goal, unlimited, ReviewScheduler.parse(intervals).joinToString(","), preset, exam)
    }
}

const val DEFAULT_INTERVALS = "1,3,7,14,30,60"
const val LEGACY_DEFAULT_INTERVALS = "1,3,7,14,30"

/** v1.1 시험일 D-day와 남은 기간 학습 페이스 */
object ExamDate {
    fun parse(text: String?): java.time.LocalDate? = runCatching { java.time.LocalDate.parse(text!!.trim()) }.getOrNull()

    /** 시험일까지 남은 일수(시험 당일 0, 지난 경우 음수) */
    fun daysLeft(exam: java.time.LocalDate, today: java.time.LocalDate): Long = java.time.temporal.ChronoUnit.DAYS.between(today, exam)

    fun label(days: Long): String = when {
        days > 0 -> "D-$days"
        days == 0L -> "D-DAY"
        else -> "D+${-days}"
    }

    /** 오늘을 포함해 시험 전날까지 남은 학습일에 남은 개념을 나누면 하루 몇 개념인지(올림). 시험이 지났거나 남은 개념이 없으면 null */
    fun conceptsPerDay(remainingConcepts: Int, days: Long): Int? =
        if (days <= 0 || remainingConcepts <= 0) null else ((remainingConcepts + days - 1) / days).toInt()
}

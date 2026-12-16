package com.cpaconceptlab.study.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cpaconceptlab.study.AppContainer
import com.cpaconceptlab.study.BuildConfig
import com.cpaconceptlab.study.data.backup.BackupKind
import com.cpaconceptlab.study.data.backup.BackupManager
import com.cpaconceptlab.study.data.backup.RestoreMode
import com.cpaconceptlab.study.data.importer.ContentCoverageValidator
import com.cpaconceptlab.study.data.repository.ContentSnapshot
import com.cpaconceptlab.study.data.repository.UserSettings
import com.cpaconceptlab.study.data.repository.UserSnapshot
import com.cpaconceptlab.study.domain.usecase.Overview
import com.cpaconceptlab.study.domain.usecase.StatsCalculator
import com.cpaconceptlab.study.notify.StudyReminder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class DashboardState(
    val content: ContentSnapshot,
    val user: UserSnapshot,
    val overview: Overview,
    val now: Long,
)

sealed interface LoadState {
    data object Loading : LoadState
    data object Ready : LoadState
    data class Failed(val message: String) : LoadState
}

class MainViewModel(val container: AppContainer) : ViewModel() {
    private val contentRepo = container.contentRepository
    private val studyRepo = container.studyRepository
    private val settingsRepo = container.settingsRepository

    private val _load = MutableStateFlow<LoadState>(LoadState.Loading)
    val load: StateFlow<LoadState> = _load.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    /** 날짜가 바뀌면(자정) 통계를 다시 계산하기 위한 시계 */
    private val clock = MutableStateFlow(System.currentTimeMillis())

    val settings: StateFlow<UserSettings> = settingsRepo.settings
        .stateIn(viewModelScope, SharingStarted.Eagerly, UserSettings())

    /** 저장된 설정을 한 번이라도 읽었는지(최초 실행 안내가 기본값 때문에 잠깐 뜨지 않게) */
    val settingsReady: StateFlow<Boolean> = settingsRepo.settings.map { true }
        .stateIn(viewModelScope, SharingStarted.Eagerly, false)

    /** 복습 주기 변경 후 사용자가 선택한 경우에만 예정 일정을 다시 계산(기록·숙달도 유지) */
    fun rescheduleReviews(intervals: List<Int>) = viewModelScope.launch {
        val n = container.studyRepository.rescheduleUpcoming(intervals, System.currentTimeMillis())
        showMessage("예정된 복습 ${n}건의 날짜를 새 주기로 다시 계산했습니다. 풀이기록과 숙달도는 그대로입니다.")
    }

    /** 학습데이터 삭제(확인 절차 후 호출). 콘텐츠·설정은 유지된다. 로그인 중이면 모든 기기에서 삭제된다. */
    fun clearLearningData() = viewModelScope.launch {
        val signedIn = sync.signedIn
        runCatching { sync.clearEverywhere() }
            .onSuccess { showMessage(if (signedIn) "모든 기기의 학습기록을 삭제했습니다. 콘텐츠와 설정은 그대로입니다." else "학습기록을 삭제했습니다. 개념·문제 콘텐츠와 설정은 그대로입니다.") }
            .onFailure { showMessage("이 기기의 학습기록은 삭제했지만 클라우드 삭제에 실패했습니다. 인터넷 연결 후 다시 시도해 주세요.") }
    }

    /* ── v1.2 기기 간 동기화 ── */
    val sync = container.syncEngine
    val syncState = sync.state

    /** 실행·복귀 시, 기록이 바뀐 뒤 몇 초 모아서 동기화 */
    fun syncSoon(delayMs: Long = 4_000) {
        if (!sync.signedIn) return
        pendingSync?.cancel()
        pendingSync = container.appScope.launch { delay(delayMs); sync.sync() }
    }
    private var pendingSync: kotlinx.coroutines.Job? = null

    fun syncNow() = viewModelScope.launch { if (sync.sync()) showMessage("동기화했습니다") }

    fun signInWithGoogle(idToken: String) = viewModelScope.launch {
        runCatching { sync.signIn(idToken) }
            .onSuccess { showMessage("로그인했습니다. 이 기기 기록과 계정 기록을 합쳤습니다.") }
    }

    fun signOutSync() = viewModelScope.launch { sync.signOut(); showMessage("로그아웃했습니다. 이 기기의 학습기록은 그대로입니다.") }

    fun deleteCloudData() = viewModelScope.launch {
        runCatching { sync.deleteCloudData() }
            .onSuccess { showMessage("클라우드 동기화 데이터를 삭제하고 로그아웃했습니다. 이 기기의 기록은 남아 있습니다.") }
            .onFailure { showMessage("삭제하지 못했습니다. 인터넷 연결을 확인해 주세요.") }
    }

    val content: StateFlow<ContentSnapshot?> = contentRepo.snapshot

    val dashboard: StateFlow<DashboardState?> = combine(
        contentRepo.snapshot.filterNotNull(), studyRepo.userSnapshot, clock,
    ) { c, u, now ->
        val ov = StatsCalculator.overview(c, u, now)
        DashboardState(c, u, ov, now)
    }.flowOn(Dispatchers.Default).stateIn(viewModelScope, SharingStarted.Eagerly, null)

    val contentVersions = contentRepo.versions.stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    init {
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { contentRepo.syncBundled() }
                _load.value = LoadState.Ready
            } catch (e: Exception) {
                _load.value = LoadState.Failed("콘텐츠를 불러오지 못했습니다: ${e.message}")
            }
        }
        viewModelScope.launch {
            while (isActive) { delay(60_000); clock.value = System.currentTimeMillis() }
        }
        // v1.2: 학습기록·공유 설정이 바뀌면 잠시 모아 동기화
        viewModelScope.launch {
            var first = true
            combine(studyRepo.userSnapshot, settingsRepo.settings.map { it.synced() }) { _, _ -> Unit }.collect {
                if (first) first = false else syncSoon()
            }
        }
        // v1.1: 앱을 열 때마다 학습 알림 예약을 설정과 맞춘다(강제 종료 등으로 예약이 사라진 경우 복구)
        viewModelScope.launch(Dispatchers.IO) {
            runCatching { StudyReminder.apply(container.appContext, settingsRepo.current()) }
        }
    }

    fun tick() { clock.value = System.currentTimeMillis() }

    fun consumeMessage() { _message.value = null }
    fun showMessage(m: String) { _message.value = m }

    fun updateSettings(transform: (UserSettings) -> UserSettings) {
        viewModelScope.launch { settingsRepo.update(transform) }
    }

    fun validationReport(): ContentCoverageValidator.Report? =
        content.value?.let { contentRepo.validationReport(it) }

    // ── 콘텐츠 가져오기 ──
    fun importContent(json: String, fileName: String) {
        viewModelScope.launch {
            val r = withContext(Dispatchers.IO) { contentRepo.importUserPack(json, fileName) }
            _message.value = buildString {
                append(if (r.success) "가져오기 완료 — " else "가져오기 실패 — ")
                append(r.message)
                r.plan?.errors?.take(5)?.forEach { append("\n• ").append(it) }
                r.plan?.warnings?.take(3)?.forEach { append("\n• ").append(it) }
            }
        }
    }

    // ── 백업·복원 ──
    suspend fun exportBackup(kind: BackupKind): String = withContext(Dispatchers.IO) {
        container.backupManager.export(
            kind = kind,
            settings = settings.value,
            appVersionCode = BuildConfig.VERSION_CODE,
            contentVersion = content.value?.bundledVersion ?: 0,
            now = System.currentTimeMillis(),
        )
    }

    fun inspectBackup(json: String): Result<BackupManager.Inspection> = runCatching {
        val c = content.value ?: ContentSnapshot.EMPTY
        container.backupManager.inspect(
            json,
            knownConceptIds = c.allConcepts.map { it.id }.toSet(),
            knownQuestionIds = c.allQuestions.map { it.id }.toSet(),
            currentContentVersion = c.bundledVersion,
        )
    }

    fun restore(inspection: BackupManager.Inspection, mode: RestoreMode) {
        viewModelScope.launch {
            try {
                val result = withContext(Dispatchers.IO) { container.backupManager.restore(inspection, mode) }
                val packMsgs = withContext(Dispatchers.IO) { contentRepo.reapplyPacks(result.importedPacks) }
                if (mode == RestoreMode.REPLACE && result.settings != null) settingsRepo.write(result.settings)
                _message.value = result.message + packMsgs.joinToString("") { "\n• $it" }
            } catch (e: Exception) {
                _message.value = "복원 중 오류가 발생하여 변경을 취소했습니다: ${e.message}"
            }
        }
    }

    // ── 학습 화면 공용 동작 ──
    fun markViewed(conceptId: String) {
        viewModelScope.launch { studyRepo.markConceptViewed(conceptId, System.currentTimeMillis()) }
    }

    /** v1.1 학습 알림 켜기/끄기·시각 변경 */
    fun setReminder(enabled: Boolean, hour: Int, minute: Int) {
        viewModelScope.launch {
            settingsRepo.update { it.copy(reminderEnabled = enabled, reminderHour = hour, reminderMinute = minute) }
            withContext(Dispatchers.IO) { StudyReminder.apply(container.appContext, settingsRepo.current()) }
        }
    }

    /** v1.1 알림이 어떻게 보이는지 바로 확인 */
    fun previewReminder() {
        val d = dashboard.value ?: return
        val s = settings.value
        val (t, b) = StudyReminder.message(d.overview.dueQuestions, d.overview.todayUniqueSolved, s.dailyGoal, s.goalUnlimited)
            ?: ("오늘 목표를 이미 채웠어요" to "목표를 채운 날에는 알림을 보내지 않습니다.")
        StudyReminder.show(container.appContext, t, b)
    }

    fun rememberSearch(q: String) = updateSettings { it.withSearch(q) }
    fun clearSearchHistory() = updateSettings { it.copy(recentSearches = "") }

    fun toggleBookmark(conceptId: String) { viewModelScope.launch { studyRepo.toggleBookmark(conceptId) } }
    fun saveMemo(conceptId: String, memo: String) { viewModelScope.launch { studyRepo.saveMemo(conceptId, memo) } }

    val appVersion: String = "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"
}

val DashboardState.mastery get() = overview.masteryByConcept
fun StateFlow<DashboardState?>.mapOverview() = map { it?.overview }

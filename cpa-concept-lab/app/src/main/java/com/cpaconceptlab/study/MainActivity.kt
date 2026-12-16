package com.cpaconceptlab.study

import kotlinx.coroutines.launch
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.cpaconceptlab.study.domain.model.QuizMode
import com.cpaconceptlab.study.domain.model.QuizScope
import com.cpaconceptlab.study.ui.LoadState
import com.cpaconceptlab.study.ui.MainViewModel
import com.cpaconceptlab.study.ui.components.ProgressLine
import com.cpaconceptlab.study.ui.components.SectionCard
import com.cpaconceptlab.study.ui.concepts.ConceptScreen
import com.cpaconceptlab.study.ui.home.HomeScreen
import com.cpaconceptlab.study.ui.quiz.QuizScreen
import com.cpaconceptlab.study.ui.quiz.QuizSetupScreen
import com.cpaconceptlab.study.ui.quiz.QuizViewModel
import com.cpaconceptlab.study.ui.review.WrongNotesScreen
import com.cpaconceptlab.study.ui.settings.SettingsScreen
import com.cpaconceptlab.study.ui.settings.ValidationReportScreen
import com.cpaconceptlab.study.ui.statistics.StatsScreen
import com.cpaconceptlab.study.ui.home.ExamSubjectScreen
import com.cpaconceptlab.study.ui.subjects.SubjectScreen
import com.cpaconceptlab.study.ui.theme.CpaTheme
import com.cpaconceptlab.study.ui.search.SearchScreen
import com.cpaconceptlab.study.ui.planner.BookmarksScreen
import com.cpaconceptlab.study.ui.planner.ExamDateScreen
import com.cpaconceptlab.study.ui.planner.ReminderScreen
import androidx.compose.material.icons.filled.Search

class MainActivity : ComponentActivity() {
    override fun onResume() {
        super.onResume()
        // v1.2: 앱으로 돌아올 때 다른 기기(PC 등)의 기록을 받아온다
        val c = (application as CpaApplication).container
        if (c.syncEngine.signedIn) c.appScope.launch { c.syncEngine.sync() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as CpaApplication).container
        setContent {
            val vm: MainViewModel = viewModel(factory = viewModelFactory { initializer { MainViewModel(container) } })
            val settings by vm.settings.collectAsState()
            CpaTheme(themeMode = settings.themeMode, fontScale = settings.fontScale) {
                AppRoot(vm)
            }
        }
    }
}

private data class Tab(val route: String, val label: String, val icon: androidx.compose.ui.graphics.vector.ImageVector)

private val TABS = listOf(
    Tab("home", "홈", Icons.Filled.Home),
    Tab("subjects", "과목", Icons.AutoMirrored.Filled.List),
    Tab("wrong", "오답노트", Icons.Filled.Edit),
    Tab("stats", "통계", Icons.Filled.Info),
    Tab("settings", "설정", Icons.Filled.Settings),
)

private val TITLES = mapOf(
    "home" to "CPA Concept Lab", "subjects" to "과목", "wrong" to "오답노트", "stats" to "학습 통계", "settings" to "설정",
    "subject" to "개념 목록", "concept" to "개념 학습", "setup" to "문제 풀이 설정", "quiz" to "학습 문제", "examSubject" to "과목별 학습현황",
    "report" to "개념 누락 검증 리포트", "reviewSettings" to "복습 주기", "notice" to "이용 안내", "privacy" to "개인정보 처리방침",
    "goalSettings" to "오늘의 문제 목표", "appInfo" to "앱 정보", "syncSettings" to "기기 간 동기화",
    "search" to "개념 검색", "bookmarks" to "북마크", "examSettings" to "시험일(D-day)", "reminderSettings" to "학습 알림",
)

fun NavHostController.startQuiz(mode: QuizMode, scope: QuizScope, size: Int) {
    navigate("quiz/${mode.name}/${Uri.encode(scope.encode())}/$size/${System.nanoTime()}")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AppRoot(vm: MainViewModel) {
    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route?.substringBefore("/")?.substringBefore("?") ?: "home"
    val load by vm.load.collectAsState()
    val dash by vm.dashboard.collectAsState()
    val content by vm.content.collectAsState()
    val settings by vm.settings.collectAsState()
    val message by vm.message.collectAsState()
    val settingsReady by vm.settingsReady.collectAsState()
    val isTab = TABS.any { it.route == route }
    // 단원 문제 풀기 시트(범위, 제목)
    var unitSheet by remember { mutableStateOf<Pair<QuizScope, String>?>(null) }
    val backDispatcher = androidx.activity.compose.LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(TITLES[route] ?: "CPA Concept Lab", style = MaterialTheme.typography.titleLarge) },
                navigationIcon = {
                    // v1.1: 상단 뒤로 버튼도 시스템 뒤로가기와 같은 경로로 보내 문제 풀이 중 나가기 확인이 동작하게 한다
                    if (!isTab) IconButton(onClick = { backDispatcher?.onBackPressed() ?: nav.popBackStack() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "뒤로") }
                },
                actions = {
                    // v1.1: 어디서든 개념 검색
                    if (route != "search" && route != "quiz") IconButton(onClick = { nav.navigate("search") }) {
                        Icon(androidx.compose.material.icons.Icons.Filled.Search, "개념 검색")
                    }
                    // 모든 학습 화면에서 즉시 글자 크기 조절
                    TextButton(
                        onClick = { vm.updateSettings { it.copy(fontScale = (it.fontScale - 0.1f).coerceAtLeast(0.85f)) } },
                        modifier = Modifier.semantics { contentDescription = "글자 작게" },
                    ) { Text("가−") }
                    TextButton(
                        onClick = { vm.updateSettings { it.copy(fontScale = (it.fontScale + 0.1f).coerceAtMost(1.5f)) } },
                        modifier = Modifier.semantics { contentDescription = "글자 크게" },
                    ) { Text("가+") }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface),
            )
        },
        bottomBar = {
            if (isTab) NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                TABS.forEach { t ->
                    NavigationBarItem(
                        selected = route == t.route,
                        onClick = {
                            nav.navigate(t.route) {
                                popUpTo("home") { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = { Icon(t.icon, t.label) },
                        label = { Text(t.label) },
                    )
                }
            }
        },
    ) { padding ->
        val d = dash
        when {
            load is LoadState.Failed -> Column(Modifier.padding(padding).padding(24.dp)) { Text((load as LoadState.Failed).message) }
            load is LoadState.Loading || d == null -> Column(
                Modifier.fillMaxSize().padding(padding), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                CircularProgressIndicator()
                Text("학습 콘텐츠 준비 중…", modifier = Modifier.padding(top = 12.dp))
                Text(
                    "처음 실행하거나 앱을 업데이트한 직후에는 개념·문제를 정리하느라 조금 걸릴 수 있습니다. 학습기록은 그대로 유지됩니다.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 32.dp, vertical = 8.dp),
                )
            }
            else -> NavHost(nav, startDestination = "home", modifier = Modifier.padding(padding)) {
                val quiz: (QuizMode, QuizScope) -> Unit = { m, s -> nav.startQuiz(m, s, settings.sessionSize) }
                val openConcept: (String) -> Unit = { nav.navigate("concept/$it") }
                val unitQuiz: (QuizScope, String) -> Unit = { s, title -> unitSheet = s to title }
                composable("home") {
                    dash?.let {
                        HomeScreen(
                            it, settings, quiz, { nav.navigate("setup") }, { id -> nav.navigate("examSubject/$id") }, { nav.navigate("goalSettings") },
                            onOpenConcept = openConcept,
                            onOpenExamDate = { nav.navigate("examSettings") },
                            onOpenSearch = { nav.navigate("search") },
                            onOpenBookmarks = { nav.navigate("bookmarks") },
                        )
                    }
                }
                composable("subjects") {
                    dash?.let { ds ->
                        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            // v1.0.7: 레거시 '재무회계' 팩(중급·고급회계로 재분류됨)은 표시하지 않는다
                            items(ds.content.subjects.filter { it.examSubject != "LEGACY" }.sortedBy { it.sortOrder }) { s ->
                                val concepts = ds.content.concepts.filter { it.subjectId == s.id }
                                val enabled = s.isActive && concepts.isNotEmpty()
                                SectionCard(title = s.name, modifier = Modifier.clickable(enabled = enabled) { nav.navigate("subject/${s.id}") }) {
                                    if (enabled) {
                                        val studied = concepts.count { ds.overview.masteryByConcept[it.id]?.name != "NOT_STARTED" }
                                        ProgressLine("대단원 ${ds.content.chaptersOf(s.id).size}개 · 개념 학습", studied, concepts.size)
                                    } else Text("콘텐츠 팩을 가져오면 학습할 수 있습니다.", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
                composable("subject/{id}", arguments = listOf(navArgument("id") { type = NavType.StringType })) { e ->
                    dash?.let { SubjectScreen(it, e.arguments?.getString("id") ?: "IA", openConcept, quiz, unitQuiz) }
                }
                composable("concept/{id}", arguments = listOf(navArgument("id") { type = NavType.StringType })) { e ->
                    dash?.let {
                        // 문제풀이에서 들어왔으면 '문제로 돌아가기'로 같은 세션(뒤 화면의 ViewModel)으로 복귀한다
                        val fromQuiz = nav.previousBackStackEntry?.destination?.route?.startsWith("quiz") == true
                        ConceptScreen(
                            it, e.arguments?.getString("id") ?: "", vm::markViewed, vm::toggleBookmark, vm::saveMemo, openConcept, quiz,
                            initialTab = settings.lastConceptTab,
                            onTabChange = { t -> vm.updateSettings { s -> s.copy(lastConceptTab = t) } },
                            onBackToQuiz = if (fromQuiz) ({ nav.popBackStack() }) else null,
                            appVersion = vm.appVersion,
                            onStartUnitQuiz = unitQuiz,
                            onSiblingConcept = { id ->
                                nav.navigate("concept/$id") { popUpTo("concept/{id}") { inclusive = true } }
                            },
                        )
                    }
                }
                composable("examSubject/{id}", arguments = listOf(navArgument("id") { type = NavType.StringType })) { e ->
                    dash?.let { ExamSubjectScreen(it, e.arguments?.getString("id") ?: "ACC") { id -> nav.navigate("subject/$id") } }
                }
                composable("wrong") { dash?.let { WrongNotesScreen(it, openConcept, quiz) } }
                composable("stats") { dash?.let { StatsScreen(it, openConcept) } }
                composable("settings") { SettingsScreen(vm, onOpenReport = { nav.navigate("report") }, onNavigate = { r -> nav.navigate(r) }) }
                composable("reviewSettings") { com.cpaconceptlab.study.ui.settings.ReviewSettingsScreen(vm) }
                composable("goalSettings") { com.cpaconceptlab.study.ui.settings.GoalSettingsScreen(vm) }
                composable("notice") { com.cpaconceptlab.study.ui.settings.NoticeScreen() }
                composable("privacy") { com.cpaconceptlab.study.ui.settings.PrivacyScreen() }
                composable("syncSettings") { com.cpaconceptlab.study.ui.settings.SyncScreen(vm) }
                composable("appInfo") { com.cpaconceptlab.study.ui.settings.AppInfoScreen(vm) }
                composable("report") { ValidationReportScreen(vm) }
                composable("search") {
                    dash?.let { SearchScreen(it, settings, openConcept, vm::rememberSearch, vm::clearSearchHistory) }
                }
                composable("bookmarks") { dash?.let { BookmarksScreen(it, openConcept, quiz) } }
                composable("examSettings") { ExamDateScreen(vm) }
                composable("reminderSettings") { ReminderScreen(vm) }
                composable("setup") {
                    QuizSetupScreen(content, QuizMode.of(settings.lastMode), QuizScope.decode(settings.lastScope), settings.sessionSize) { m, s, size ->
                        nav.startQuiz(m, s, size)
                    }
                }
                composable(
                    "quiz/{mode}/{scope}/{size}/{nonce}",
                    arguments = listOf(
                        navArgument("mode") { type = NavType.StringType },
                        navArgument("scope") { type = NavType.StringType },
                        navArgument("size") { type = NavType.IntType },
                        navArgument("nonce") { type = NavType.StringType },
                    ),
                ) { e ->
                    val mode = QuizMode.of(e.arguments?.getString("mode"))
                    val scope = QuizScope.decode(Uri.decode(e.arguments?.getString("scope")))
                    val size = e.arguments?.getInt("size") ?: 10
                    val nonce = e.arguments?.getString("nonce") ?: ""
                    val qvm: QuizViewModel = viewModel(
                        key = "quiz-$nonce",
                        factory = viewModelFactory { initializer { QuizViewModel(vm.container, mode, scope, size) } },
                    )
                    QuizScreen(
                        vm = qvm,
                        content = content,
                        onOpenConcept = openConcept,
                        onFinish = { nav.popBackStack("home", inclusive = false) },
                        onRestart = { nav.popBackStack(); nav.startQuiz(mode, scope, size) },
                        onAdvance = { nav.popBackStack(); nav.startQuiz(QuizMode.ADVANCED, scope, size) },
                        onRetryAllLevels = { nav.popBackStack(); nav.startQuiz(mode, scope.copy(minLevel = 1, maxLevel = 5), size) },
                        onExit = { nav.popBackStack() },
                        appVersion = vm.appVersion,
                    )
                }
            }
        }
    }

    unitSheet?.let { (scope, title) ->
        content?.let { cs ->
            com.cpaconceptlab.study.ui.quiz.StartQuizSheet(
                title = title, baseScope = scope, content = cs,
                initialMode = QuizMode.of(settings.lastMode),
                initialDifficulty = com.cpaconceptlab.study.domain.model.Difficulty.of(settings.lastDifficulty),
                initialKind = com.cpaconceptlab.study.domain.model.QuestionKind.of(settings.lastKind),
                onDismiss = { unitSheet = null },
                onStart = { m, s, d, k ->
                    vm.updateSettings { it.copy(lastDifficulty = d.name, lastKind = k.name) }
                    unitSheet = null
                    nav.startQuiz(m, s, settings.sessionSize)
                },
            )
        }
    }
    if (settingsReady && !settings.noticeAcknowledged) {
        com.cpaconceptlab.study.ui.common.FirstRunNoticeDialog { vm.updateSettings { it.copy(noticeAcknowledged = true) } }
    }

    message?.let { m ->
        AlertDialog(
            onDismissRequest = vm::consumeMessage,
            confirmButton = { TextButton(onClick = vm::consumeMessage) { Text("확인") } },
            text = { Column(Modifier.verticalScroll(rememberScrollState())) { Text(m) } },
        )
    }
}

package com.cpaconceptlab.study.ui.planner

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cpaconceptlab.study.data.repository.ExamDate
import com.cpaconceptlab.study.data.repository.UserSettings
import com.cpaconceptlab.study.domain.model.QuizMode
import com.cpaconceptlab.study.domain.model.QuizScope
import com.cpaconceptlab.study.domain.model.ScopeType
import com.cpaconceptlab.study.domain.usecase.ExamSubjectProgress
import com.cpaconceptlab.study.notify.StudyReminder
import com.cpaconceptlab.study.ui.DashboardState
import com.cpaconceptlab.study.ui.MainViewModel
import com.cpaconceptlab.study.ui.components.EmptyState
import com.cpaconceptlab.study.ui.components.SectionCard
import com.cpaconceptlab.study.ui.components.VSpace
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

private val DATE_KO = DateTimeFormatter.ofPattern("yyyy년 M월 d일 (E)", java.util.Locale.KOREAN)

/** 남은(학습 완료하지 않은) 개념 수: 5개 시험과목 합계 */
fun remainingConcepts(dash: DashboardState): Int =
    ExamSubjectProgress.summary(dash.content, dash.user).sumOf { (it.totalConcepts - it.completedConcepts).coerceAtLeast(0) }

/** 홈 상단: 시험 D-day와 하루 권장 학습량. 시험일이 없으면 설정을 권하는 한 줄 카드. */
@Composable
fun ExamCountdownCard(dash: DashboardState, settings: UserSettings, onSetDate: () -> Unit) {
    val exam = ExamDate.parse(settings.examDate)
    val today = LocalDate.now(ZoneId.systemDefault())
    if (exam == null) {
        Surface(
            shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerLow,
            modifier = Modifier.fillMaxWidth().clickable(onClick = onSetDate).testTag("dday-empty"),
        ) {
            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("시험일을 정하면 D-day와 하루에 공부할 개념 수를 알려 드려요.", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                TextButton(onClick = onSetDate) { Text("시험일 설정") }
            }
        }
        return
    }
    val days = ExamDate.daysLeft(exam, today)
    val remaining = remember(dash) { remainingConcepts(dash) }
    val perDay = ExamDate.conceptsPerDay(remaining, days)
    Surface(
        shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.primaryContainer,
        modifier = Modifier.fillMaxWidth().clickable(onClick = onSetDate).testTag("dday-card"),
    ) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("CPA 시험 · ${exam.format(DATE_KO)}", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onPrimaryContainer)
                Text(
                    when {
                        days < 0 -> "시험이 끝났습니다. 다음 시험일로 바꿔 주세요."
                        remaining == 0 -> "모든 개념 학습을 마쳤어요. 복습과 실전 모의로 마무리하세요."
                        perDay != null -> "남은 개념 ${"%,d".format(remaining)}개 · 하루 ${perDay}개씩이면 시험 전에 끝나요"
                        else -> "오늘이 시험일입니다. 마지막 정리만!"
                    },
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onPrimaryContainer,
                )
            }
            Text(ExamDate.label(days), style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.onPrimaryContainer)
        }
    }
}

/** 홈: 최근 학습한 개념(최대 5개) 바로 열기 */
@Composable
fun RecentConceptsCard(dash: DashboardState, onOpenConcept: (String) -> Unit) {
    val recent = remember(dash) {
        dash.user.conceptProgress.filter { it.lastStudiedAt != null && dash.content.conceptById[it.conceptId]?.isActive == true }
            .sortedByDescending { it.lastStudiedAt }.take(5)
    }
    if (recent.isEmpty()) return
    SectionCard(title = "최근 학습한 개념") {
        recent.forEach { p ->
            val c = dash.content.conceptById[p.conceptId] ?: return@forEach
            Row(
                Modifier.fillMaxWidth().clickable { onOpenConcept(c.id) }.padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(c.koreanName, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(dash.content.chapterById[c.chapterId]?.title.orEmpty(), style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (p.isBookmarked) Text("★", color = MaterialTheme.colorScheme.primary)
                Text("  ›", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** 설정 > 시험일(D-day) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ExamDateScreen(vm: MainViewModel) {
    val settings by vm.settings.collectAsState()
    val current = ExamDate.parse(settings.examDate)
    val state = rememberDatePickerState(
        initialSelectedDateMillis = current?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli(),
    )
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Text(
            current?.let { "현재 시험일: ${it.format(DATE_KO)} (${ExamDate.label(ExamDate.daysLeft(it, LocalDate.now()))})" } ?: "시험일이 설정되지 않았습니다.",
            style = MaterialTheme.typography.titleSmall,
        )
        Text(
            "공인회계사 1차 시험일은 해마다 금융감독원 공고로 정해집니다. 공고된 날짜를 확인해 입력하세요.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        VSpace(8)
        DatePicker(state = state, title = null, showModeToggle = true)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    state.selectedDateMillis?.let { ms ->
                        val d = Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate()
                        vm.updateSettings { it.copy(examDate = d.toString()) }
                        vm.showMessage("시험일을 ${d.format(DATE_KO)}로 저장했습니다. 홈 화면에 D-day가 표시됩니다.")
                    }
                },
                enabled = state.selectedDateMillis != null, modifier = Modifier.weight(1f),
            ) { Text("저장") }
            OutlinedButton(
                onClick = { vm.updateSettings { it.copy(examDate = "") }; vm.showMessage("시험일을 지웠습니다.") },
                enabled = current != null, modifier = Modifier.weight(1f),
            ) { Text("시험일 지우기") }
        }
    }
}

/** 설정 > 학습 알림 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReminderScreen(vm: MainViewModel) {
    val settings by vm.settings.collectAsState()
    val ctx = LocalContext.current
    val time = rememberTimePickerState(initialHour = settings.reminderHour, initialMinute = settings.reminderMinute, is24Hour = false)
    var denied by remember { mutableStateOf(false) }
    val askPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) { denied = false; vm.setReminder(true, time.hour, time.minute) } else denied = true
    }
    fun enable() {
        if (Build.VERSION.SDK_INT >= 33 && !StudyReminder.canNotify(ctx)) askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        else vm.setReminder(true, time.hour, time.minute)
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        SectionCard(title = "매일 학습 알림") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (settings.reminderEnabled) "켜짐 · 매일 ${"%02d:%02d".format(settings.reminderHour, settings.reminderMinute)} 무렵" else "꺼짐",
                        style = MaterialTheme.typography.titleSmall)
                    Text("복습할 문제 수와 오늘 목표를 알려 줍니다. 오늘 목표를 이미 채웠다면 알리지 않습니다.",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Switch(
                    checked = settings.reminderEnabled,
                    onCheckedChange = { on -> if (on) enable() else vm.setReminder(false, time.hour, time.minute) },
                    modifier = Modifier.testTag("reminder-switch"),
                )
            }
            if (denied) {
                VSpace(8)
                Text("알림 권한이 거부되어 알림을 켤 수 없습니다. 휴대폰 설정에서 이 앱의 알림을 허용해 주세요.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                TextButton(onClick = {
                    val i = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
                    runCatching { ctx.startActivity(i) }
                }) { Text("알림 설정 열기") }
            }
        }
        VSpace(12)
        SectionCard(title = "알림 시각") {
            TimePicker(state = time)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { if (settings.reminderEnabled) vm.setReminder(true, time.hour, time.minute) else enable() }, modifier = Modifier.weight(1f)) {
                    Text(if (settings.reminderEnabled) "이 시각으로 변경" else "이 시각에 알림 켜기")
                }
                FilledTonalButton(onClick = { if (StudyReminder.canNotify(ctx)) vm.previewReminder() else enable() }, modifier = Modifier.weight(1f)) {
                    Text("지금 미리 보기")
                }
            }
            Text("배터리 절약을 위해 정확한 시각이 아니라 그 무렵(수 분 이내)에 알림이 올 수 있습니다. 알림은 기기 안에서만 만들어지며 어떤 정보도 밖으로 보내지 않습니다.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** 북마크한 개념 모아 보기 + 북마크 개념 문제 풀기 */
@Composable
fun BookmarksScreen(dash: DashboardState, onOpenConcept: (String) -> Unit, onStartQuiz: (QuizMode, QuizScope) -> Unit) {
    val marks = remember(dash) {
        dash.user.conceptProgress.filter { it.isBookmarked }
            .mapNotNull { p -> dash.content.conceptById[p.conceptId]?.takeIf { it.isActive }?.let { it to p } }
            .sortedWith(compareBy({ dash.content.subjects.firstOrNull { s -> s.id == it.first.subjectId }?.sortOrder ?: 99 }, { it.first.sortOrder }))
    }
    if (marks.isEmpty()) {
        Column(Modifier.padding(16.dp)) { EmptyState("북마크한 개념이 없습니다. 개념 화면 위쪽의 ☆ 북마크를 누르면 여기에 모입니다.") }
        return
    }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { onStartQuiz(QuizMode.BASIC, QuizScope(ScopeType.BOOKMARK)) }, modifier = Modifier.weight(1f)) { Text("기본 문제로 풀기") }
                Button(onClick = { onStartQuiz(QuizMode.ADVANCED, QuizScope(ScopeType.BOOKMARK)) }, modifier = Modifier.weight(1f)) { Text("심화 문제로 풀기") }
            }
            Text("북마크 ${marks.size}개", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp))
        }
        items(marks, key = { it.first.id }) { (c, p) ->
            Surface(
                shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerLow,
                modifier = Modifier.fillMaxWidth().clickable { onOpenConcept(c.id) },
            ) {
                Column(Modifier.padding(12.dp)) {
                    Text("★ ${c.koreanName}", style = MaterialTheme.typography.titleSmall)
                    Text(
                        listOfNotNull(dash.content.subjects.firstOrNull { it.id == c.subjectId }?.name, dash.content.chapterById[c.chapterId]?.title)
                            .joinToString(" · "),
                        style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary,
                    )
                    if (p.memo.isNotBlank()) Text("메모: ${p.memo}", style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    else Text(c.definition, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

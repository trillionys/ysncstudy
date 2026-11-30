package com.cpaconceptlab.study.ui.search

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AssistChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cpaconceptlab.study.data.repository.UserSettings
import com.cpaconceptlab.study.domain.model.MasteryLevel
import com.cpaconceptlab.study.domain.usecase.ConceptSearch
import com.cpaconceptlab.study.ui.DashboardState
import com.cpaconceptlab.study.ui.components.VSpace

/** v1.1 통합 개념 검색: 모든 과목의 개념을 이름·초성·영문·코드·정의로 찾는다. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SearchScreen(
    dash: DashboardState,
    settings: UserSettings,
    onOpenConcept: (String) -> Unit,
    onRemember: (String) -> Unit,
    onClearHistory: () -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    val c = dash.content
    val visibleSubjects = remember(c) { c.subjects.filter { it.examSubject != "LEGACY" && it.isActive }.map { it.id }.toSet() }
    val pool = remember(c) { c.concepts.filter { it.subjectId in visibleSubjects } }
    val hits = remember(query, pool) { ConceptSearch.search(pool, query) }
    val subjectName = remember(c) { c.subjects.associate { it.id to it.name } }

    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        VSpace(8)
        OutlinedTextField(
            value = query, onValueChange = { query = it },
            label = { Text("개념 이름·초성·영문·코드로 검색") },
            placeholder = { Text("예: 유효이자율, ㅇㅎㅇㅈㅇ, lease, IA203") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().focusRequester(focus).testTag("search-field"),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { keyboard?.hide(); onRemember(query) }),
            trailingIcon = { if (query.isNotEmpty()) TextButton(onClick = { query = "" }) { Text("지우기") } },
        )
        VSpace(8)
        if (query.isBlank()) {
            val recent = settings.recentSearchList
            if (recent.isNotEmpty()) {
                androidx.compose.foundation.layout.Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Text("최근 검색", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    TextButton(onClick = onClearHistory) { Text("모두 지우기") }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    recent.forEach { r -> AssistChip(onClick = { query = r }, label = { Text(r) }) }
                }
                VSpace(12)
            }
            Text(
                "전체 ${pool.size}개 개념에서 찾습니다. 초성만 입력해도 됩니다(예: ㄱㅁㅅㅅ → 감모손실).",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            return@Column
        }
        Text(
            if (hits.isEmpty()) "‘${query.trim()}’에 맞는 개념이 없습니다. 띄어쓰기 없이 핵심 단어만 넣어 보세요."
            else "검색 결과 ${hits.size}개${if (hits.size >= 80) " 이상(상위 80개)" else ""}",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        LazyColumn(contentPadding = PaddingValues(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.testTag("search-results")) {
            items(hits, key = { it.concept.id }) { h ->
                val k = h.concept
                val level = dash.overview.masteryByConcept[k.id]
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    modifier = Modifier.fillMaxWidth().clickable { onRemember(query); onOpenConcept(k.id) },
                ) {
                    Column(Modifier.padding(12.dp)) {
                        Text(k.koreanName, style = MaterialTheme.typography.titleSmall)
                        Text(
                            listOfNotNull(subjectName[k.subjectId], c.chapterById[k.chapterId]?.title, k.id,
                                if (level != null && level != MasteryLevel.NOT_STARTED) level.label else null).joinToString(" · "),
                            style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary,
                        )
                        Text(k.definition, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis,
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

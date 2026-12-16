package com.cpaconceptlab.study.ui.settings

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.cpaconceptlab.study.BuildConfig
import com.cpaconceptlab.study.sync.SyncEngine
import com.cpaconceptlab.study.ui.MainViewModel
import com.cpaconceptlab.study.ui.components.SectionCard
import com.cpaconceptlab.study.ui.components.VSpace
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** 구글 계정 선택 → Google ID 토큰(동기화 로그인용). 취소하면 null */
suspend fun requestGoogleIdToken(context: Context, webClientId: String): String? {
    val option = GetSignInWithGoogleOption.Builder(webClientId).build()
    val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
    return try {
        val cred = CredentialManager.create(context).getCredential(context, request).credential
        if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) GoogleIdTokenCredential.createFrom(cred.data).idToken
        else throw IllegalStateException("지원하지 않는 로그인 방식입니다")
    } catch (e: GetCredentialCancellationException) {
        null
    }
}

private val TIME = DateTimeFormatter.ofPattern("M월 d일 HH:mm")

@Composable
fun SyncScreen(vm: MainViewModel) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val st by vm.syncState.collectAsState()
    var busy by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    val configured = BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotBlank()

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).testTag("sync")) {
        SectionCard(title = "기기 간 동기화") {
            Text(
                "Google 계정으로 로그인하면 휴대폰 앱과 PC 버전(웹)의 학습기록이 자동으로 합쳐집니다. " +
                    "로그인하지 않으면 지금처럼 이 기기 안에만 저장됩니다.",
                style = MaterialTheme.typography.bodyMedium,
            )
            VSpace(10)
            if (st.signedIn) {
                Text(st.name.ifBlank { "Google 계정" }, style = MaterialTheme.typography.titleMedium)
                Text(st.email, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                VSpace(8)
                StatusLine(st)
                VSpace(10)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { vm.syncNow() }, enabled = st.phase != SyncEngine.Phase.SYNCING) { Text("지금 동기화") }
                    OutlinedButton(onClick = { vm.signOutSync() }) { Text("로그아웃") }
                }
            } else {
                if (st.phase == SyncEngine.Phase.ERROR) { StatusLine(st); VSpace(8) }
                Button(
                    onClick = {
                        busy = true
                        scope.launch {
                            try {
                                val token = requestGoogleIdToken(ctx, BuildConfig.GOOGLE_WEB_CLIENT_ID)
                                if (token != null) vm.signInWithGoogle(token).join()
                            } catch (e: NoCredentialException) {
                                vm.showMessage("이 기기에 Google 계정이 없습니다. 기기 설정에서 Google 계정을 추가해 주세요.")
                            } catch (e: Exception) {
                                vm.showMessage("로그인하지 못했습니다: ${e.message ?: e::class.java.simpleName}")
                            } finally {
                                busy = false
                            }
                        }
                    },
                    enabled = configured && !busy,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (busy) CircularProgressIndicator(Modifier.padding(end = 8.dp), strokeWidth = 2.dp)
                    Text("Google로 로그인")
                }
                if (!configured) {
                    VSpace(6)
                    Text("이 버전에는 동기화 서버 설정이 아직 들어 있지 않습니다. 다음 업데이트에서 사용할 수 있습니다.",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }
        }
        VSpace(12)
        SectionCard(title = "동기화되는 것") {
            Text(
                "• 문제 풀이 진도·복습 일정, 오답노트, 개념 진도\n• 북마크·메모\n• 학습일(기기별로 합산)\n• 오늘의 목표·복습 주기·시험일\n\n" +
                    "글자 크기·테마·알림은 기기마다 따로 둡니다. 문항별 풀이 이력 목록은 이 기기에만 남습니다.",
                style = MaterialTheme.typography.bodyMedium,
            )
            VSpace(8)
            Text(
                "• 처음 로그인하면 이 기기 기록과 계정 기록이 합쳐집니다.\n" +
                    "• 다른 계정으로 바꿔 로그인하면 이 기기 기록을 비우고 새 계정 기록을 받습니다.\n" +
                    "• 로그인 중에 '학습데이터 삭제'를 하면 모든 기기에서 함께 지워집니다.\n" +
                    "• 두 기기에서 같은 문제를 동기화 전에 각각 풀면 나중에 푼 기록이 남습니다.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (st.signedIn) {
            VSpace(12)
            SectionCard(title = "클라우드 데이터") {
                Text("서버(Firebase)에 저장된 내 동기화 데이터를 모두 지우고 로그아웃합니다. 각 기기에 저장된 기록은 남습니다.",
                    style = MaterialTheme.typography.bodySmall)
                VSpace(6)
                TextButton(onClick = { confirmDelete = true }) { Text("클라우드 동기화 데이터 삭제", color = MaterialTheme.colorScheme.error) }
            }
        }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("클라우드 데이터를 삭제할까요?") },
            text = { Text("서버의 동기화 데이터를 지우고 로그아웃합니다. 되돌릴 수 없습니다. 다시 로그인하면 그 기기의 기록이 다시 올라갑니다.") },
            confirmButton = { TextButton(onClick = { confirmDelete = false; vm.deleteCloudData() }) { Text("삭제", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("취소") } },
        )
    }
}

@Composable
private fun StatusLine(st: SyncEngine.State) {
    val color = when (st.phase) {
        SyncEngine.Phase.ERROR -> MaterialTheme.colorScheme.error
        SyncEngine.Phase.SYNCED -> MaterialTheme.colorScheme.primary
        else -> MaterialTheme.colorScheme.onSurfaceVariant
    }
    val time = if (st.lastSyncedAt > 0) " · " + TIME.format(Instant.ofEpochMilli(st.lastSyncedAt).atZone(ZoneId.systemDefault())) else ""
    Text(st.message + time, style = MaterialTheme.typography.bodySmall, color = color, modifier = Modifier.fillMaxWidth())
}

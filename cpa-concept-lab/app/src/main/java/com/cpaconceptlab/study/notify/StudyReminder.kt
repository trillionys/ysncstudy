package com.cpaconceptlab.study.notify

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.cpaconceptlab.study.CpaApplication
import com.cpaconceptlab.study.MainActivity
import com.cpaconceptlab.study.R
import com.cpaconceptlab.study.data.repository.UserSettings
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/**
 * v1.1 매일 학습 알림. 기기 안에서만 동작한다(서버·계정 없음).
 * 정확한 시각 알람 권한이 필요 없도록 '대략 그 시각'(inexact) 반복 알람을 쓴다. 기기 재부팅·앱 업데이트 후 다시 예약한다.
 * 오늘 목표를 이미 채웠다면 알림을 보내지 않는다.
 */
object StudyReminder {
    const val CHANNEL_ID = "study_reminder"
    private const val REQUEST = 7001
    const val ACTION_FIRE = "com.cpaconceptlab.study.action.STUDY_REMINDER"

    /** 다음 알림 시각(지금 이후 가장 가까운 hour:minute) */
    fun nextTrigger(now: LocalDateTime, hour: Int, minute: Int): LocalDateTime {
        val today = now.toLocalDate().atTime(LocalTime.of(hour.coerceIn(0, 23), minute.coerceIn(0, 59)))
        return if (today.isAfter(now)) today else today.plusDays(1)
    }

    /** 알림 문구: 복습 예정 수와 오늘 푼 수·목표로 만든다. 목표를 채웠으면 null(알림 안 보냄). */
    fun message(due: Int, solvedToday: Int, goal: Int?, unlimited: Boolean): Pair<String, String>? {
        if (!unlimited && goal != null && solvedToday >= goal) return null
        val title = if (due > 0) "오늘 복습할 문제 ${due}개가 기다리고 있어요" else "오늘의 CPA 학습 시간이에요"
        val body = when {
            unlimited -> if (solvedToday > 0) "오늘 ${solvedToday}문제를 풀었어요. 조금 더 이어가 볼까요?" else "짧게라도 개념 하나, 문제 몇 개로 흐름을 이어가요."
            solvedToday > 0 -> "오늘 목표 ${goal}문제 중 ${solvedToday}문제를 풀었어요. ${goal!! - solvedToday}문제 남았어요."
            else -> "오늘 목표는 ${goal}문제예요. 복습부터 시작해 보세요."
        }
        return title to body
    }

    fun canNotify(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun pending(context: Context): PendingIntent =
        PendingIntent.getBroadcast(
            context, REQUEST,
            Intent(context, ReminderReceiver::class.java).setAction(ACTION_FIRE),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    /** 설정에 맞춰 알림을 예약하거나 취소한다. */
    fun apply(context: Context, s: UserSettings) {
        val am = context.getSystemService(AlarmManager::class.java) ?: return
        am.cancel(pending(context))
        if (!s.reminderEnabled) return
        ensureChannel(context)
        val zone = ZoneId.systemDefault()
        val at = nextTrigger(LocalDateTime.now(zone), s.reminderHour, s.reminderMinute).atZone(zone).toInstant().toEpochMilli()
        am.setInexactRepeating(AlarmManager.RTC_WAKEUP, at, AlarmManager.INTERVAL_DAY, pending(context))
    }

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "학습 알림", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "매일 정한 시각에 복습할 문제와 오늘 목표를 알려 줍니다."
                },
            )
        }
    }

    fun show(context: Context, title: String, body: String) {
        if (!canNotify(context)) return
        ensureChannel(context)
        val open = PendingIntent.getActivity(
            context, REQUEST + 1,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_study)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()
        runCatching { NotificationManagerCompat.from(context).notify(REQUEST, n) }
    }
}

/** 알림 시각 도래·재부팅·앱 업데이트를 받는 수신기(외부 앱에는 공개하지 않음). */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext as? CpaApplication ?: return
        val pending = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            try {
                val settings = app.container.settingsRepository.current()
                when (intent.action) {
                    Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIMEZONE_CHANGED ->
                        StudyReminder.apply(context, settings)
                    StudyReminder.ACTION_FIRE -> if (settings.reminderEnabled) {
                        val dao = app.container.db.progressDao()
                        val zone = ZoneId.systemDefault()
                        val endOfToday = LocalDate.now(zone).plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
                        val due = dao.dueCount(endOfToday)
                        val solved = dao.studyDay(LocalDate.now(zone).toEpochDay())?.solvedCount ?: 0
                        StudyReminder.message(due, solved, settings.dailyGoal, settings.goalUnlimited)?.let { (t, b) ->
                            StudyReminder.show(context, t, b)
                        }
                    }
                }
            } finally {
                pending.finish()
            }
        }
    }
}

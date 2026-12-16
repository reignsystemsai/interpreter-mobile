package ai.interpreter.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import com.facebook.react.bridge.Promise

class ActiveCallService : Service() {
    private var wakeLock: PowerManager.WakeLock? = null
    private var foreground = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            // Promote even if setup was cancelled while Android was starting the service.
            if (!foreground) {
                val notification = buildNotification()
                if (Build.VERSION.SDK_INT >= 30) {
                    val types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
                    startForeground(NOTIFICATION_ID, notification, types)
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
                foreground = true
            }
            if (callIds.isEmpty()) {
                stopWhenIdle()
            } else {
                if (wakeLock == null) {
                    wakeLock = getSystemService(PowerManager::class.java)
                        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Interpreter:ActiveCall")
                        .apply { setReferenceCounted(false); acquire() }
                }
                instance = this
                pendingStarts.values.forEach { it.resolve(null) }
                pendingStarts.clear()
            }
        } catch (error: RuntimeException) {
            pendingStarts.values.forEach { it.reject("CALL_SERVICE_START", error) }
            pendingStarts.clear()
            callIds.clear()
            stopWhenIdle()
        }
        return START_NOT_STICKY
    }

    private fun buildNotification(): Notification {
        val openApp = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Ongoing calls", NotificationManager.IMPORTANCE_LOW),
            )
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
        }
        return builder.setSmallIcon(applicationInfo.icon)
            .setContentTitle("Interpreter call in progress")
            .setContentIntent(openApp)
            .setCategory(Notification.CATEGORY_CALL)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()
    }

    private fun stopWhenIdle() {
        if (instance === this) instance = null
        releaseWakeLock()
        if (foreground) stopForeground(STOP_FOREGROUND_REMOVE)
        foreground = false
        stopSelf()
    }

    private fun releaseWakeLock() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        releaseWakeLock()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_ID = "active_calls"
        private const val NOTIFICATION_ID = 2

        // React Native dispatches these methods to the main thread, like the service callbacks.
        private val callIds = mutableSetOf<String>()
        private val pendingStarts = mutableMapOf<String, Promise>()
        private var instance: ActiveCallService? = null

        fun start(context: Context, callId: String, promise: Promise) {
            callIds.add(callId)
            if (instance != null) {
                promise.resolve(null)
                return
            }
            pendingStarts.put(callId, promise)?.resolve(null)
            if (pendingStarts.size > 1) return
            val intent = Intent(context, ActiveCallService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
                else context.startService(intent)
            } catch (error: RuntimeException) {
                callIds.remove(callId)
                pendingStarts.remove(callId)
                promise.reject("CALL_SERVICE_START", error)
            }
        }

        fun stop(callId: String) {
            callIds.remove(callId)
            pendingStarts.remove(callId)?.reject("CALL_SERVICE_CANCELLED", "The call ended during setup.")
            if (callIds.isEmpty()) instance?.stopWhenIdle()
        }
    }
}

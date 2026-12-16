package ai.interpreter.mobile

import android.app.Activity
import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import org.json.JSONObject

private const val CHANNEL_ID = "calls"
private const val CALL_NOTIFICATION = 1
private const val ACTION_OPEN = "interpreter.call.OPEN"
private const val ACTION_ANSWER = "interpreter.call.ANSWER"
private const val ACTION_DECLINE = "interpreter.call.DECLINE"
private val callIdPattern = Regex("[0-9a-fA-F-]{36}")

private fun notifications(context: Context) = context.getSystemService(NotificationManager::class.java)

private fun ringtoneAttributes() =
    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build()

private fun createCallChannel(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val channel = NotificationChannel(CHANNEL_ID, "Incoming calls", 5) // Expo AndroidImportance.MAX
    channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), ringtoneAttributes())
    channel.enableVibration(true)
    notifications(context).createNotificationChannel(channel)
}

class IncomingCallMessagingService : ExpoFirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        // Expo wraps custom data in the FCM "body" field.
        val payload = try { JSONObject(message.data["body"] ?: "{}") } catch (_: Exception) { JSONObject() }
        val type = payload.optString("type")
        if (type != "interpreter_incoming_call" && type != "interpreter_call_cancelled") {
            super.onMessageReceived(message)
            return
        }
        val id = payload.optString("callId")
        val kind = payload.optString("kind")
        val expiresAt = payload.optLong("expiresAt")
        if (!callIdPattern.matches(id) || kind !in listOf("classic", "translator") || expiresAt <= System.currentTimeMillis()) return
        if (type == "interpreter_call_cancelled") {
            getSharedPreferences("incoming_calls", MODE_PRIVATE).edit().putString("cancelled", id).apply()
            notifications(this).cancel(id, CALL_NOTIFICATION)
            return
        }
        val foreground = ActivityManager.RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(foreground)
        val unlocked = !getSystemService(KeyguardManager::class.java).isKeyguardLocked
        val screenOn = getSystemService(android.os.PowerManager::class.java).isInteractive
        if (foreground.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND && unlocked && screenOn) return
        if (getSharedPreferences("incoming_calls", MODE_PRIVATE).getString("cancelled", null) == id) return
        postCall(id, kind, expiresAt)
    }

    private fun postCall(id: String, kind: String, expiresAt: Long) {
        val manager = notifications(this)
        if (!manager.areNotificationsEnabled()) return
        val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            createCallChannel(this)
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this).setPriority(Notification.PRIORITY_MAX).setSound(sound, ringtoneAttributes())
        }
        fun action(value: String): PendingIntent {
            val intent = Intent(this, IncomingCallActivity::class.java)
                .setAction(value).setData(Uri.parse("interpreter-call://incoming/$id"))
                .putExtra("callId", id).putExtra("kind", kind).putExtra("expiresAt", expiresAt)
            return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val open = action(ACTION_OPEN)
        val answer = action(ACTION_ANSWER)
        val decline = action(ACTION_DECLINE)
        val title = if (kind == "translator") "Incoming Translator Call" else "Incoming Interpreter call"
        builder.setSmallIcon(applicationInfo.icon)
            .setContentTitle(title)
            .setContentIntent(open)
            .setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
        if (Build.VERSION.SDK_INT >= 26) builder.setTimeoutAfter(expiresAt - System.currentTimeMillis())
        if (Build.VERSION.SDK_INT >= 31) {
            val caller = Person.Builder().setName(title).setImportant(true).build()
            builder.setStyle(Notification.CallStyle.forIncomingCall(caller, decline, answer))
        } else {
            builder.addAction(Notification.Action.Builder(null, "Decline", decline).build())
            builder.addAction(Notification.Action.Builder(null, "Answer", answer).build())
        }
        if (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()) builder.setFullScreenIntent(open, true)
        manager.notify(id, CALL_NOTIFICATION, builder.build().apply {
            flags = flags or Notification.FLAG_INSISTENT
        })
        if (Build.VERSION.SDK_INT < 26) {
            Handler(Looper.getMainLooper()).postDelayed({ manager.cancel(id, CALL_NOTIFICATION) },
                (expiresAt - System.currentTimeMillis()).coerceAtLeast(0))
        }
    }
}

class IncomingCallActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val id = intent.getStringExtra("callId") ?: return finish()
        val kind = intent.getStringExtra("kind") ?: return finish()
        val expiry = intent.getLongExtra("expiresAt", 0)
        val manager = notifications(this)
        if (expiry <= System.currentTimeMillis() || manager.activeNotifications.none { it.tag == id && it.id == CALL_NOTIFICATION }) return finish()
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        fun respond(action: String) {
            if (manager.activeNotifications.any { it.tag == id && it.id == CALL_NOTIFICATION }) {
                manager.cancel(id, CALL_NOTIFICATION)
                IncomingCallBridge.enqueue(id, kind, action)
                startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            }
            finish()
        }
        val action = intent.action
        if (action == ACTION_ANSWER || action == ACTION_DECLINE) return respond(action)

        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 32, 32, 32)
        }
        content.addView(TextView(this).apply {
            text = if (kind == "translator") "Incoming Translator Call" else "Incoming Interpreter call"
            textSize = 24f
        })
        content.addView(Button(this).apply { text = "Answer"; setOnClickListener { respond(ACTION_ANSWER) } })
        content.addView(Button(this).apply { text = "Decline"; setOnClickListener { respond(ACTION_DECLINE) } })
        setContentView(content)
        handler.post(object : Runnable {
            override fun run() {
                if (expiry <= System.currentTimeMillis() || manager.activeNotifications.none { it.tag == id && it.id == CALL_NOTIFICATION }) finish()
                else handler.postDelayed(this, 500)
            }
        })
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}

object IncomingCallBridge {
    private data class Action(val id: String, val kind: String, val action: String)
    private var pending: Action? = null
    private var onLockScreen = false

    @Synchronized fun enqueue(id: String, kind: String, action: String) {
        pending = Action(id, kind, if (action == ACTION_ANSWER) "answer" else "decline")
    }

    @Synchronized fun prepare(activity: Activity) {
        if (pending == null) return
        onLockScreen = activity.getSystemService(KeyguardManager::class.java).isKeyguardLocked
        if (onLockScreen) showLocked(activity, true)
    }

    @Synchronized fun consume() = pending?.let { value ->
        pending = null
        Arguments.createMap().apply {
            putString("id", value.id)
            putString("kind", value.kind)
            putString("action", value.action)
        }
    }

    @Synchronized fun release(activity: Activity) {
        if (onLockScreen) showLocked(activity, false)
        onLockScreen = false
    }

    private fun showLocked(activity: Activity, enabled: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) activity.setShowWhenLocked(enabled)
        else {
            @Suppress("DEPRECATION")
            val flag = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            if (enabled) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
        }
    }
}

class IncomingCallPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(IncomingCallModule(context))
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

private class IncomingCallModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val mainHandler = Handler(Looper.getMainLooper())

    init {
        context.addActivityEventListener(object : BaseActivityEventListener() {
            override fun onNewIntent(intent: Intent) {
                if (context.hasActiveReactInstance()) {
                    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("interpreterIncomingCallAction", null)
                }
            }
        })
    }

    override fun getName() = "InterpreterIncomingCalls"

    @ReactMethod fun startActiveCall(callId: String, promise: Promise) {
        mainHandler.post { ActiveCallService.start(context.applicationContext, callId, promise) }
    }

    @ReactMethod fun stopActiveCall(callId: String) {
        mainHandler.post { ActiveCallService.stop(callId) }
    }

    @ReactMethod fun prepareCallChannel(promise: Promise) {
        createCallChannel(context)
        promise.resolve(null)
    }

    @ReactMethod fun consumeAction(promise: Promise) = promise.resolve(IncomingCallBridge.consume())

    @ReactMethod fun cancelNotification(id: String) = notifications(context).cancel(id, CALL_NOTIFICATION)

    @ReactMethod fun releaseLockScreen() {
        val activity = getCurrentActivity() ?: return
        activity.runOnUiThread { IncomingCallBridge.release(activity) }
    }

    @ReactMethod fun needsFullScreenPermission(promise: Promise) {
        promise.resolve(Build.VERSION.SDK_INT >= 34 && !notifications(context).canUseFullScreenIntent())
    }

    @ReactMethod fun openFullScreenSettings() {
        if (Build.VERSION.SDK_INT >= 34) {
            val intent = Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                Uri.parse("package:${context.packageName}"))
            getCurrentActivity()?.let { runCatching { it.startActivity(intent) } }
        }
    }
}

package PHONE_APP_PACKAGE

import android.app.Activity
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
import android.provider.Settings
import android.view.WindowManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import org.json.JSONObject
import java.util.UUID

internal const val PHONE_CHANNEL = "helux-incoming-calls"
internal const val PHONE_NOTICE_ID = 1
internal const val PHONE_SCOPE = "PHONE_APP_ID"
internal const val PHONE_ACTIONS = "phone_incoming_actions"
internal const val PHONE_CANCELLATIONS = "phone_incoming_cancellations"

internal fun validCall(data: Map<String, String>): Boolean {
    val expiry = data["expiresAt"]?.toLongOrNull() ?: return false
    val now = System.currentTimeMillis()
    val callId = data["callId"] ?: return false
    return data["appId"] == PHONE_SCOPE &&
        runCatching { UUID.fromString(callId).toString().equals(callId, true) }.getOrDefault(false) &&
        data["kind"] in setOf("classic", "translator") && expiry > now && expiry <= now + 90_000
}

internal fun prepareCallChannel(manager: NotificationManager) {
    if (Build.VERSION.SDK_INT < 26) return
    val channel = NotificationChannel(PHONE_CHANNEL, "Incoming calls", NotificationManager.IMPORTANCE_HIGH)
    val ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    channel.lockscreenVisibility = Notification.VISIBILITY_PRIVATE
    channel.enableVibration(true)
    channel.vibrationPattern = longArrayOf(0, 500, 300, 500)
    channel.setSound(ringtone, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build())
    manager.createNotificationChannel(channel)
}

class PhoneMessagingService : ExpoFirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data["body"]?.let { encoded ->
            runCatching {
                val json = JSONObject(encoded)
                json.keys().asSequence().associateWith { json.getString(it) }
            }.getOrNull()?.takeIf { it["appId"] == PHONE_SCOPE }
        } ?: message.data
        if (data["type"] !in setOf("phone.incoming", "phone.cancel")) {
            super.onMessageReceived(message)
            return
        }
        if (!validCall(data)) return
        val manager = getSystemService(NotificationManager::class.java)
        val callId = data.getValue("callId")
        val cancellations = getSharedPreferences(PHONE_CANCELLATIONS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val cleanup = cancellations.edit()
        for ((id, expiry) in cancellations.all) {
            if (expiry is Long && expiry <= now) cleanup.remove(id)
        }
        if (data["type"] == "phone.cancel") {
            cleanup.putLong(callId, data.getValue("expiresAt").toLong()).apply()
            manager.cancel(callId, PHONE_NOTICE_ID)
            PhoneTelecom.cancelRinging(callId)
            return
        }
        cleanup.apply()
        if (cancellations.getLong(callId, 0) > now) return
        // A self-managed Telecom call can show CallStyle on Android 13+ without
        // requesting POST_NOTIFICATIONS. Older devices use the system's usual grant.
        if (!manager.areNotificationsEnabled()) {
            if (Build.VERSION.SDK_INT >= 33) PhoneTelecom.offer(this, data)
            return
        }
        postIncomingCall(this, data)
    }
}

internal fun postIncomingCall(context: Context, data: Map<String, String>) {
    if (!validCall(data)) return
    val manager = context.getSystemService(NotificationManager::class.java)
    val callId = data.getValue("callId")
    prepareCallChannel(manager)
    val ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    val payload = JSONObject(data).toString()
    fun action(name: String): PendingIntent {
        val intent = Intent(context, PhoneIncomingActivity::class.java).apply {
            this.action = name
            this.data = Uri.Builder().scheme("reign-phone").authority("incoming").appendPath(callId).appendPath(name).build()
            putExtra("phonePayload", payload)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val open = action("open")
    val answer = action("answer")
    val decline = action("decline")
    val caller = data["callerLabel"]?.take(80)?.ifBlank { null } ?: "Incoming call"
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, PHONE_CHANNEL) else Notification.Builder(context)
    builder.setSmallIcon(android.R.drawable.sym_call_incoming)
        .setCategory(Notification.CATEGORY_CALL)
        .setContentTitle("Incoming call")
        .setContentText(caller)
        .setContentIntent(open)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setOngoing(true)
    if (Build.VERSION.SDK_INT >= 26) builder.setTimeoutAfter(data.getValue("expiresAt").toLong() - System.currentTimeMillis())
    if (Build.VERSION.SDK_INT < 26) {
        @Suppress("DEPRECATION")
        builder.setPriority(Notification.PRIORITY_MAX).setSound(ringtone)
    }
    if (Build.VERSION.SDK_INT >= 31) {
        builder.setStyle(Notification.CallStyle.forIncomingCall(Person.Builder().setName(caller).build(), decline, answer))
    } else {
        @Suppress("DEPRECATION")
        builder.addAction(android.R.drawable.sym_action_call, "Answer", answer)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", decline)
    }
    if (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()) builder.setFullScreenIntent(open, true)
    val notification = builder.build()
    notification.flags = notification.flags or Notification.FLAG_INSISTENT
    notification.flags = notification.flags or Notification.FLAG_ONLY_ALERT_ONCE
    manager.notify(callId, PHONE_NOTICE_ID, notification)
}

internal object PhoneLockScreen {
    fun prepare(activity: Activity) {
        val inbox = activity.getSharedPreferences(PHONE_ACTIONS, Context.MODE_PRIVATE)
        if (inbox.getString("action", null) != "answer") return
        val data = runCatching {
            val json = JSONObject(inbox.getString("payload", null) ?: "")
            json.keys().asSequence().associateWith { json.getString(it) }
        }.getOrNull() ?: return
        if (validCall(data) && activity.getSystemService(KeyguardManager::class.java).isKeyguardLocked) {
            setVisible(activity, true)
        }
    }

    fun setVisible(activity: Activity, visible: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) activity.setShowWhenLocked(visible)
        else if (visible) {
            @Suppress("DEPRECATION")
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
        } else {
            @Suppress("DEPRECATION")
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
        }
    }
}

class PhoneIncomingPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(PhoneIncomingModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class PhoneIncomingModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName(): String = "PhoneIncoming"

    @ReactMethod
    fun takePendingAction(promise: Promise) {
        val inbox = context.getSharedPreferences(PHONE_ACTIONS, Context.MODE_PRIVATE)
        val raw = inbox.getString("payload", null)
        val action = inbox.getString("action", null)
        if (raw == null || action == null) {
            promise.resolve(null)
            return
        }
        inbox.edit().clear().apply()
        try {
            val json = JSONObject(raw)
            val data = Arguments.createMap()
            json.keys().forEach { data.putString(it, json.getString(it)) }
            promise.resolve(Arguments.createMap().apply {
                putString("action", action)
                putMap("data", data)
            })
        } catch (error: Exception) {
            promise.reject("PHONE_ACTION", error)
        }
    }

    @ReactMethod
    fun prepareChannel(promise: Promise) {
        prepareCallChannel(context.getSystemService(NotificationManager::class.java))
        PhoneTelecom.register(context)
        promise.resolve(null)
    }

    @ReactMethod
    fun dismissCall(callId: String) {
        context.getSystemService(NotificationManager::class.java).cancel(callId, PHONE_NOTICE_ID)
    }

    @ReactMethod
    fun updateTelecomCall(callId: String, connected: Boolean) {
        if (connected) PhoneTelecom.activate(callId) else PhoneTelecom.finish(callId)
    }

    @ReactMethod
    fun takeTelecomEnd(promise: Promise) {
        promise.resolve(PhoneTelecom.takeEnd())
    }

    @ReactMethod
    fun releaseLockScreen() {
        context.currentActivity?.let { activity ->
            activity.runOnUiThread { PhoneLockScreen.setVisible(activity, false) }
        }
    }

    @ReactMethod
    fun setFullScreenEnabled(promise: Promise) {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()) {
            promise.resolve(true)
            return
        }
        try {
            val intent = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            promise.resolve(false)
        } catch (error: Exception) {
            promise.reject("PHONE_FULLSCREEN", error)
        }
    }
}

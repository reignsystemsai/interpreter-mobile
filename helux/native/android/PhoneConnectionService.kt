package PHONE_APP_PACKAGE

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.telecom.Connection
import android.telecom.ConnectionRequest
import android.telecom.ConnectionService
import android.telecom.DisconnectCause
import android.telecom.PhoneAccount
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import org.json.JSONObject
import java.util.concurrent.ConcurrentLinkedQueue

private const val CALL_PAYLOAD = "helux.phone.payload"

internal fun dispatchPhoneAction(context: Context, payload: String, callId: String, action: String) {
    context.getSystemService(NotificationManager::class.java).cancel(callId, PHONE_NOTICE_ID)
    if (action == "answer") PhoneTelecom.accepting(callId)
    if (action == "decline") PhoneTelecom.finish(callId, DisconnectCause.REJECTED)
    context.getSharedPreferences(PHONE_ACTIONS, Context.MODE_PRIVATE).edit()
        .putString("payload", payload).putString("action", action).apply()
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { launch ->
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        context.startActivity(launch)
    }
}

internal object PhoneTelecom {
    private val main = Handler(Looper.getMainLooper())
    private val connections = mutableMapOf<String, Connection>()
    private val acceptingCalls = mutableSetOf<String>()
    private val ended = ConcurrentLinkedQueue<String>()
    @Volatile private var registered = false

    private fun handle(context: Context) =
        PhoneAccountHandle(ComponentName(context, PhoneConnectionService::class.java), PHONE_SCOPE)

    fun register(context: Context) {
        if (Build.VERSION.SDK_INT < 33 || registered) return
        val telecom = context.getSystemService(TelecomManager::class.java) ?: return
        registered = runCatching {
            telecom.registerPhoneAccount(PhoneAccount.builder(handle(context), "Helux")
                .setCapabilities(PhoneAccount.CAPABILITY_SELF_MANAGED).build())
            true
        }.getOrDefault(false)
    }

    fun offer(context: Context, data: Map<String, String>) {
        if (Build.VERSION.SDK_INT < 33) return
        register(context)
        if (!registered) return
        val telecom = context.getSystemService(TelecomManager::class.java) ?: return
        val account = handle(context)
        main.post {
            if (connections.containsKey(data.getValue("callId"))) return@post
            runCatching {
                if (telecom.isIncomingCallPermitted(account)) {
                    telecom.addNewIncomingCall(account, Bundle().apply {
                        putString(CALL_PAYLOAD, JSONObject(data).toString())
                    })
                }
            }
        }
    }

    fun attach(callId: String, connection: Connection, timeout: Long) {
        connections[callId] = connection
        main.postDelayed({
            if (connections[callId] === connection && connection.state == Connection.STATE_RINGING) {
                finish(callId, DisconnectCause.MISSED)
            }
        }, timeout.coerceAtLeast(0))
    }

    fun accepting(callId: String) {
        main.post { if (connections.containsKey(callId)) acceptingCalls.add(callId) }
    }

    fun cancelRinging(callId: String) {
        main.post {
            if (callId !in acceptingCalls && connections[callId]?.state == Connection.STATE_RINGING) finish(callId)
        }
    }

    fun activate(callId: String) {
        main.post { connections[callId]?.setActive() }
    }

    fun finish(callId: String, reason: Int = DisconnectCause.REMOTE) {
        main.post {
            acceptingCalls.remove(callId)
            connections.remove(callId)?.apply {
                setDisconnected(DisconnectCause(reason))
                destroy()
            }
        }
    }

    fun requestEnd(callId: String) { ended.add(callId) }
    fun takeEnd(): String? = ended.poll()
}

class PhoneConnectionService : ConnectionService() {
    override fun onCreateIncomingConnection(connectionManagerPhoneAccount: PhoneAccountHandle?, request: ConnectionRequest): Connection {
        val raw = request.extras?.getString(CALL_PAYLOAD)
            ?: request.extras?.getBundle(TelecomManager.EXTRA_INCOMING_CALL_EXTRAS)?.getString(CALL_PAYLOAD)
        val data = runCatching {
            val json = JSONObject(raw ?: "")
            json.keys().asSequence().associateWith { json.getString(it) }
        }.getOrNull()
        if (raw == null || data == null || !validCall(data)) {
            return Connection.createFailedConnection(DisconnectCause(DisconnectCause.ERROR))
        }
        val callId = data.getValue("callId")
        val context = applicationContext
        if (getSharedPreferences(PHONE_CANCELLATIONS, Context.MODE_PRIVATE).getLong(callId, 0) > System.currentTimeMillis()) {
            return Connection.createFailedConnection(DisconnectCause(DisconnectCause.CANCELED))
        }
        val connection = object : Connection() {
            override fun onShowIncomingCallUi() = postIncomingCall(context, data)
            override fun onAnswer() = dispatchPhoneAction(context, raw, callId, "answer")
            override fun onAnswer(videoState: Int) = onAnswer()
            override fun onReject() = dispatchPhoneAction(context, raw, callId, "decline")
            override fun onDisconnect() {
                if (state == STATE_RINGING) onReject()
                else {
                    PhoneTelecom.requestEnd(callId)
                    PhoneTelecom.finish(callId, DisconnectCause.LOCAL)
                }
            }
        }
        connection.connectionProperties = Connection.PROPERTY_SELF_MANAGED
        connection.setCallerDisplayName(data["callerLabel"] ?: "Helux caller", TelecomManager.PRESENTATION_ALLOWED)
        connection.setAudioModeIsVoip(true)
        connection.setRinging()
        PhoneTelecom.attach(callId, connection, data.getValue("expiresAt").toLong() - System.currentTimeMillis())
        return connection
    }
}

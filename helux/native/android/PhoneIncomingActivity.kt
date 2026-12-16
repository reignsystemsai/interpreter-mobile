package PHONE_APP_PACKAGE

import android.app.Activity
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

class PhoneIncomingActivity : Activity() {
    private val timer = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val raw = intent.getStringExtra("phonePayload")
        val data = runCatching {
            val json = JSONObject(raw ?: "")
            json.keys().asSequence().associateWith { json.getString(it) }
        }.getOrNull()
        if (raw == null || data == null || !validCall(data)) {
            finish()
            return
        }
        val action = intent.action
        if (action == "answer" || action == "decline") {
            openPhone(raw, data.getValue("callId"), action)
            return
        }
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        val callId = data.getValue("callId")
        val manager = getSystemService(NotificationManager::class.java)
        val expiry = data.getValue("expiresAt").toLong()
        val check = object : Runnable {
            override fun run() {
                if (System.currentTimeMillis() >= expiry ||
                    manager.activeNotifications.none { it.tag == callId && it.id == PHONE_NOTICE_ID }) finish()
                else timer.postDelayed(this, 750)
            }
        }
        timer.postDelayed(check, 1_000)
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(24, 24, 24, 24)
            addView(TextView(context).apply { text = "Incoming call"; textSize = 24f; gravity = Gravity.CENTER })
            data["callerLabel"]?.take(80)?.let { caller ->
                addView(TextView(context).apply { text = caller; textSize = 18f; gravity = Gravity.CENTER })
            }
            addView(Button(context).apply { text = "Answer"; setOnClickListener { openPhone(raw, callId, "answer") } })
            addView(Button(context).apply { text = "Decline"; setOnClickListener { openPhone(raw, callId, "decline") } })
        })
    }

    private fun openPhone(payload: String, callId: String, action: String) {
        getSystemService(NotificationManager::class.java).cancel(callId, PHONE_NOTICE_ID)
        getSharedPreferences(PHONE_ACTIONS, Context.MODE_PRIVATE).edit()
            .putString("payload", payload).putString("action", action).apply()
        packageManager.getLaunchIntentForPackage(packageName)?.let { launch ->
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            startActivity(launch)
        }
        finish()
    }

    override fun onDestroy() {
        timer.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}

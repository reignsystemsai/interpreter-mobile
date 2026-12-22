// Android crash reports. Every Android build keeps this in.
// 1. A Java/Kotlin crash sends its stack trace the moment it happens.
// 2. On the next open, Android's own record of why the app last closed is sent too (native crash, freeze, out of memory),
//    including closes from earlier builds, so nobody has to plug the phone in.
// Only the phone model, Android version, app build and the error are sent. No member or client data is added.
const fs = require('node:fs');
const path = require('node:path');
const { withMainApplication, withDangerousMod } = require('expo/config-plugins');

const URL = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/leadleve-crash';
const kotlin = (packageName, app) => `package ${packageName}

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import java.io.PrintWriter
import java.io.StringWriter
import java.net.HttpURLConnection
import java.net.URL

internal object CrashReporter {
  private const val PREFS = "crash_reporter"

  private fun header(context: Context): String {
    val info = runCatching { context.packageManager.getPackageInfo(context.packageName, 0) }.getOrNull()
    @Suppress("DEPRECATION")
    return "app=${app} build=" + (info?.versionName ?: "?") + "(" + (info?.versionCode ?: 0) + ") device=" +
      Build.MANUFACTURER + " " + Build.MODEL + " android=" + Build.VERSION.SDK_INT
  }

  private fun send(body: String): Boolean = try {
    val c = URL("${URL}").openConnection() as HttpURLConnection
    c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 4000; c.readTimeout = 4000
    c.setRequestProperty("Content-Type", "text/plain")
    c.outputStream.use { it.write(body.take(19000).toByteArray()) }
    c.responseCode in 200..299
  } catch (ignored: Throwable) { false }

  fun install(context: Context) {
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        val trace = StringWriter().also { error.printStackTrace(PrintWriter(it)) }.toString()
        val sender = Thread { send(header(context) + " kind=crash thread=" + thread.name + "\\n" + trace) }
        sender.start(); sender.join(5000)
      } catch (ignored: Throwable) {}
      previous?.uncaughtException(thread, error)
    }
    if (Build.VERSION.SDK_INT >= 30) Thread { runCatching { sendHistory(context) } }.start()
  }

  private fun sendHistory(context: Context) {
    if (Build.VERSION.SDK_INT < 30) return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val seen = prefs.getLong("lastExit", 0L)
    val manager = context.getSystemService(ActivityManager::class.java) ?: return
    val exits = manager.getHistoricalProcessExitReasons(context.packageName, 0, 10).filter { it.timestamp > seen }
    if (exits.isEmpty()) return
    val problems = exits.filter {
      it.reason == ApplicationExitInfo.REASON_CRASH || it.reason == ApplicationExitInfo.REASON_CRASH_NATIVE ||
        it.reason == ApplicationExitInfo.REASON_ANR || it.reason == ApplicationExitInfo.REASON_INITIALIZATION_FAILURE ||
        it.reason == ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE ||
        // Android closing the app while it sits in the background is normal. Only report it if it was on screen.
        (it.reason == ApplicationExitInfo.REASON_LOW_MEMORY &&
          it.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE)
    }
    if (problems.isNotEmpty()) {
      val text = problems.joinToString("\\n") { exit ->
        val name = when (exit.reason) {
          ApplicationExitInfo.REASON_CRASH -> "crash"
          ApplicationExitInfo.REASON_CRASH_NATIVE -> "native-crash"
          ApplicationExitInfo.REASON_ANR -> "freeze"
          ApplicationExitInfo.REASON_LOW_MEMORY -> "low-memory"
          ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "too-much-resource-use"
          else -> "failed-to-start"
        }
        // The freeze record is readable text. The native one is binary, so keep only its readable parts.
        val detail = runCatching {
          exit.traceInputStream?.use { input ->
            val raw = input.readBytes()
            if (exit.reason == ApplicationExitInfo.REASON_ANR) String(raw).take(5000)
            else Regex("[\\\\x20-\\\\x7E]{6,}").findAll(String(raw, Charsets.ISO_8859_1)).map { it.value }.joinToString(" | ").take(5000)
          }
        }.getOrNull() ?: ""
        "exit=" + name + " at=" + exit.timestamp + " memoryKb=" + exit.pss + " why=" + (exit.description ?: "") + "\\n" + detail
      }
      if (!send(header(context) + " kind=history\\n" + text)) return // try again next open
    }
    prefs.edit().putLong("lastExit", exits.maxOf { it.timestamp }).apply()
  }
}
`;

module.exports = function withCrashReporter(config, { app }) {
  const packageName = config.android.package;
  config = withMainApplication(config, (cfg) => {
    const src = cfg.modResults.contents;
    if (src.includes('CrashReporter.install')) return cfg;
    if (!/super\.onCreate\(\)/.test(src)) throw new Error('Crash reporter: MainApplication.onCreate was not found.');
    cfg.modResults.contents = src.replace(/super\.onCreate\(\)/, 'super.onCreate()\n    CrashReporter.install(this)');
    return cfg;
  });
  return withDangerousMod(config, ['android', async (cfg) => {
    const folder = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/java', ...packageName.split('.'));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'CrashReporter.kt'), kotlin(packageName, app));
    return cfg;
  }]);
};

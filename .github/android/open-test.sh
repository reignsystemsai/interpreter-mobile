#!/usr/bin/env bash
# Opens an Android app on a test phone the way a person would and fails if it closes or crashes.
# usage: open-test.sh <apk> <package> <log folder>
set -u
APK="$1"; PKG="$2"; OUT="$3"; mkdir -p "$OUT"
adb uninstall "$PKG" >/dev/null 2>&1
adb install -r "$APK" || { echo "INSTALL FAILED $PKG"; exit 1; }
adb logcat -c; adb logcat -b crash -c
bad=0
check() {
  if [ -z "$(adb shell pidof "$PKG" | tr -d '\r')" ]; then echo "CLOSED: $PKG is not running after: $1"; bad=1; else echo "ok: $1"; fi
}
open() { adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }
open; sleep 40; check "first open"
adb exec-out screencap -p > "$OUT/$PKG-1.png"
adb shell input keyevent KEYCODE_HOME; sleep 4; open; sleep 10; check "back from the background"
adb shell am force-stop "$PKG"; sleep 2; open; sleep 25; check "second open"
adb exec-out screencap -p > "$OUT/$PKG-2.png"
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml "$OUT/$PKG-ui.xml" >/dev/null 2>&1
echo "---- words on the screen"; grep -oE '(text|content-desc)="[^"]+"' "$OUT/$PKG-ui.xml" | sort -u | head -40
adb logcat -d -b crash > "$OUT/$PKG-crash.txt"
adb logcat -d > "$OUT/$PKG-full.txt"
adb shell dumpsys activity exit-info "$PKG" > "$OUT/$PKG-exit.txt"
if grep -qE "Process: $PKG|>>> $PKG" "$OUT/$PKG-crash.txt"; then echo "CRASHED: $PKG"; bad=1; fi
echo "---- crash log for $PKG"; head -c 7000 "$OUT/$PKG-crash.txt"
echo "---- script errors"; grep -E "ReactNativeJS" "$OUT/$PKG-full.txt" | head -30
exit $bad

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';
import { ORB_HTML } from './orbHtml';

const orbPage = { html: ORB_HTML };

/**
 * The live HELUX orb — the same moving, breathing galactic orb as the Lifestyle 6 Level 10 site.
 * It is a real-time three.js render (galaxy, stars, nebula, shimmering core, spinning rings, orbiting sparks),
 * NOT an image. Never replace it with a PNG/WebP.
 *
 * Put it as the FIRST child of a screen's root view, full screen. Every other element of the screen goes on top.
 * Screens with no orb (Agents, Contacts, Recents, Keypad, Settings, In-call video) still use it with orb={false}
 * so the living galaxy background is there.
 */
export type HeluxOrbProps = {
  /** false = galaxy background only, no orb. Default true. */
  orb?: boolean;
  /** Orb size multiplier (see the screen table in README.md). */
  big?: number;
  /** 'top' moves the orb up so its centre sits topPx from the top. Default 'home' (centre). Animates between them. */
  mode?: 'home' | 'top';
  topPx?: number;
  /** Text sunk into the orb: 'H' (square: true, fontPx: 560) or 'HELUX' (fontPx 150–205). */
  label?: string;
  fontPx?: number;
  square?: boolean;
  /** '#2F6BFF' blue or '#D22630' red — follows the user's color setting. */
  color?: string;
  /** Rings spin faster while Helux or the user is talking. */
  talking?: boolean;
  /** Live voice level 0..1 (mic or Helux voice). Rings and glow follow the rhythm. Omit for the idle breathing. */
  level?: number;
  /** Grow from small to full size on mount (app open / sign-up). Pair with playOpening(). */
  intro?: boolean;
  /** Shrink fast and float small at the top-left (above a text/email on the glass); false grows him back. */
  dock?: boolean;
  /** Push the orb down (px) from the centre — the home screen sits him a little lower. */
  offsetY?: number;
  /** Shrink away to nothing (the galaxy stays) — used on the text screen. */
  gone?: boolean;
  /** Docked but tiny — waiting until he's called on. */
  tiny?: boolean;
  /** Come to the centre to help ("help me respond"). */
  focus?: boolean;
  /** Where Helux rests when docked (px from top) and how big — per screen. */
  dockY?: number; dockScale?: number;
  /** Held down: the H presses in a little, like a real button. */
  pressed?: boolean;
  /** Orb only, transparent background — to float Helux over a blurred screen. */
  bare?: boolean;
  style?: ViewStyle;
};

export function HeluxOrb(props: HeluxOrbProps) {
  const { orb = true, big = 1, mode = 'home', topPx, label = 'HELUX', fontPx, square, color = '#2F6BFF', talking = false, level, intro, dock = false, offsetY, gone = false, tiny = false, focus = false, bare = false, dockY, dockScale, pressed = false, style } = props;
  const web = useRef<WebView>(null);
  const ready = useRef(false);
  // Android can shut the orb's own process down to save memory. That page can't be reused, so a new one takes its place.
  const [webKey, setWebKey] = useState(0);

  // Mount options are fixed per orb; changing any of them (e.g. color swap) remounts it.
  // `intro` only matters the first time the orb appears, so it is read once and never remounts the orb
  // (remounting when intro switched off was the black blink right after Helux grew in).
  const firstIntro = useRef(intro).current;
  const opts = useMemo(() => ({ orb, big, topPx, label, fontPx, square, color, offsetY, bare, intro: firstIntro }), [orb, big, topPx, label, fontPx, square, color, offsetY, bare, firstIntro]);
  const key = JSON.stringify({ orb, big, topPx, label, fontPx, square, color, offsetY, bare });
  // Stay invisible until the orb has drawn, then fade in: no blank or white frame on any device.
  const shown = useRef(new Animated.Value(0)).current;
  const boot = `(function(){var go=function(){if(window.__orb)return;window.__orb=window.HelixOrb.mount(document.getElementById('cv'),${JSON.stringify(opts)});window.__orb.setMode(${JSON.stringify(mode)});window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('ready')};(document.fonts&&document.fonts.load?document.fonts.load('700 100px "Space Grotesk"').then(go,go):go())})();true;`;

  const run = (js: string) => { if (ready.current) web.current?.injectJavaScript(`window.__orb&&(${js});true;`); };
  useEffect(() => { run(`window.__orb.setMode(${JSON.stringify(mode)})`); }, [mode]);
  useEffect(() => { run(`window.__orb.setTalking(${talking ? 'true' : 'false'})`); }, [talking]);
  const dockArgs = () => `${dock ? 'true' : 'false'},${dockY ?? 112},${dockScale ?? 0.56}`;
  useEffect(() => { run(`window.__orb.setDock&&window.__orb.setDock(${dockArgs()})`); }, [dock, dockY, dockScale]);
  useEffect(() => { run(`window.__orb.setGone&&window.__orb.setGone(${gone ? 'true' : 'false'})`); }, [gone]);
  useEffect(() => { run(`window.__orb.setTiny&&window.__orb.setTiny(${tiny ? 'true' : 'false'})`); }, [tiny]);
  useEffect(() => { run(`window.__orb.setFocus&&window.__orb.setFocus(${focus ? 'true' : 'false'})`); }, [focus]);
  useEffect(() => { if (ready.current) web.current?.injectJavaScript(`(function(){var c=document.getElementById('cv');if(c){c.style.transition='transform 130ms ease-out, filter 130ms ease-out';c.style.transform=${pressed ? "'scale(0.93)'" : "'scale(1)'"};c.style.filter=${pressed ? "'brightness(0.82)'" : "'none'"};}})();true;`); }, [pressed]);
  useEffect(() => { if (level !== undefined) run(`window.__orb.setLevel(${Math.max(0, Math.min(1, level)).toFixed(3)})`); }, [level]);

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: bare ? 'transparent' : '#000' }, style]}>
      <Animated.View style={{ flex: 1, opacity: shown }}>
      <WebView
        key={`${key}#${webKey}`}
        onRenderProcessGone={() => { ready.current = false; setWebKey(k => k + 1); }}
        ref={web}
        source={orbPage}
        originWhitelist={['*']}
        injectedJavaScript={boot}
        onMessage={(event) => {
          if (event.nativeEvent.data !== 'ready') return;
          ready.current = true;
          Animated.timing(shown, { toValue: 1, duration: 260, useNativeDriver: true }).start();
          run(`window.__orb.setMode(${JSON.stringify(mode)})`);
          run(`window.__orb.setTalking(${talking ? 'true' : 'false'})`);
          run(`window.__orb.setDock&&window.__orb.setDock(${dockArgs()})`);
          run(`window.__orb.setGone&&window.__orb.setGone(${gone ? 'true' : 'false'})`);
          run(`window.__orb.setTiny&&window.__orb.setTiny(${tiny ? 'true' : 'false'})`);
          run(`window.__orb.setFocus&&window.__orb.setFocus(${focus ? 'true' : 'false'})`);
          run(`window.__orb.setLevel(${Math.max(0, Math.min(1, level ?? 0)).toFixed(3)})`);
        }}
        onLoadStart={() => { ready.current = false; shown.setValue(0); }}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        javaScriptEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        androidLayerType="hardware"
        style={{ flex: 1, backgroundColor: bare ? 'transparent' : '#000' }}
        containerStyle={{ backgroundColor: bare ? 'transparent' : '#000' }}
      />
      </Animated.View>
    </View>
  );
}

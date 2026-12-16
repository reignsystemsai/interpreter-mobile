import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentProps, type PropsWithChildren } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, View,
  type StyleProp, type TextStyle, type ViewStyle, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';

export const muted = '#9AA3B8';
export const glass = '#FFFFFF0F';
export const danger = '#D22630';
const galaxy = require('../signup/assets/galaxy.webp');
const orb = require('../signup/assets/orb-top.webp');
const tile = require('../design/folder-2/assets/blue-orb-tile.png');

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function useFrame() {
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const scale = Math.min(width / 390, height / 844, 1.15);
  return { scale, top: (y: number) => Math.max(safe.top + 4, y * scale),
    bottom: (y: number) => Math.max(safe.bottom + 4, y * scale) };
}

export function Copy({ children, size = 14, color = '#E8EAF0', title, medium, style, lines }: PropsWithChildren<{
  size?: number; color?: string; title?: boolean; medium?: boolean;
  style?: StyleProp<TextStyle>; lines?: number;
}>) {
  return <Text numberOfLines={lines} style={[{ color, fontSize: size,
    fontFamily: title ? 'SpaceGroteskSemibold' : medium ? 'InterSemibold' : 'InterRegular' }, style]}>{children}</Text>;
}

export function Label({ children, style }: PropsWithChildren<{ style?: StyleProp<TextStyle> }>) {
  return <Copy title color="#8D96AB" size={12} style={[{ letterSpacing: 2.8 }, style]}>{children}</Copy>;
}

export function Backdrop({ children }: PropsWithChildren) {
  const theme = useHeluxTheme();
  return <View style={styles.screen}>
    <Image source={galaxy} resizeMode="cover" accessible={false} style={StyleSheet.absoluteFill} />
    {theme.accent === danger && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#66071636' }]} />}
    {children}
  </View>;
}

function useLoop(duration: number, active = true) {
  const progress = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReduceMotion(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { mounted = false; subscription.remove(); };
  }, []);
  useEffect(() => {
    progress.setValue(0);
    if (!active || reduceMotion) return;
    const animation = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration, easing: Easing.linear, useNativeDriver: true,
    }), { resetBeforeIteration: true });
    animation.start();
    return () => animation.stop();
  }, [active, duration, progress, reduceMotion]);
  return progress;
}

export function HeluxOrb({ center, size, active }: { center: number; size: number; active: boolean }) {
  const { scale } = useFrame();
  const theme = useHeluxTheme();
  const phase = useLoop(1800, active);
  const diameter = size * scale;
  return <View pointerEvents="none" style={[styles.center, { top: (center * scale) - diameter / 2, height: diameter }]}>
    {active && [0, 1].map(index => <Animated.View key={index} style={{
      position: 'absolute', width: diameter * 0.72, height: diameter * 0.72, borderRadius: diameter,
      borderWidth: 1, borderColor: theme.light,
      opacity: phase.interpolate({ inputRange: [0, 0.5, 1], outputRange: index ? [0.10, 0.48, 0.10] : [0.55, 0.1, 0.55] }),
      transform: [{ scale: phase.interpolate({ inputRange: [0, 0.5, 1], outputRange: index ? [1.19, 0.92, 1.19] : [0.91, 1.18, 0.91] }) }],
    }} />)}
    <Image source={orb} resizeMode="contain" accessible={false} style={{ width: diameter, height: diameter }} />
    {theme.accent === danger && <View style={{ position: 'absolute', width: diameter * .65, height: diameter * .65,
      borderRadius: diameter, backgroundColor: '#E3253D45' }} />}
  </View>;
}

export function GalaxyTile({ icon, size, red = false, selected = false, pulse = false }: {
  icon: IconName | string; size: number; red?: boolean; selected?: boolean; pulse?: boolean;
}) {
  const theme = useHeluxTheme();
  const spin = useLoop(36000, !red);
  const shimmer = useLoop(3400, !red);
  const beat = useLoop(1700, pulse);
  const color = red ? danger : theme.accent;
  return <View style={{ width: size, height: size }}>
    {pulse && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {
      borderRadius: size, backgroundColor: color, opacity: beat.interpolate({ inputRange: [0, 1], outputRange: [.62, 0] }),
      transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [.9, 1.65] }) }],
    }]} />}
    <View style={[styles.tile, { width: size, height: size, borderRadius: size, backgroundColor: red ? danger : '#10265D',
      boxShadow: `0 0 ${red ? 22 : 14}px ${color}B3` }]}>
      {!red && <>
        <Animated.Image source={tile} style={{ width: size * 1.43, height: size * 1.43, position: 'absolute',
          transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }} />
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.light,
          opacity: shimmer.interpolate({ inputRange: [0, .5, 1], outputRange: [0, .19, 0] }) }]} />
        {theme.accent === danger && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#C91C4988' }]} />}
      </>}
      {selected && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#FFFFFF37' }]} />}
      {icon.length === 1 ? <Copy title color="#FFF" size={24}>{icon}</Copy>
        : <Ionicons name={icon as IconName} color="#FFF" size={Math.round(size * 0.47)}
          style={red ? { transform: [{ rotate: '135deg' }] } : undefined} />}
    </View>
  </View>;
}

export function TileButton({ label, icon, size, red, selected, pulse, disabled, hideLabel, onPress, onLongPress }: {
  label: string; icon: IconName; size: number; red?: boolean; selected?: boolean;
  pulse?: boolean; disabled?: boolean; hideLabel?: boolean; onPress: () => void; onLongPress?: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress} onLongPress={onLongPress}
    hitSlop={size < 44 ? 5 : 0}
    style={({ pressed }) => [styles.button, { opacity: disabled ? .38 : pressed ? .72 : 1 }]}>
    <GalaxyTile icon={icon} size={size} red={red} selected={selected} pulse={pulse} />
    {!hideLabel && <Copy size={11.5} color="#AEB6C8" lines={1}>{label}</Copy>}
  </Pressable>;
}

export function Pill({ children, onPress, selected, icon, disabled }: PropsWithChildren<{
  onPress?: () => void; selected?: boolean; icon?: IconName; disabled?: boolean;
}>) {
  const theme = useHeluxTheme();
  const content = <>{icon && <Ionicons name={icon} size={14} color={selected ? theme.light : '#E8EAF0'} />}
    <Copy size={12.5} medium color={selected ? theme.light : undefined}>{children}</Copy></>;
  const style: StyleProp<ViewStyle> = [styles.pill, { backgroundColor: selected ? `rgba(${theme.rgb},.20)` : glass,
    minHeight: onPress ? 44 : 26, opacity: disabled ? .38 : 1 }];
  return onPress ? <Pressable style={style} disabled={disabled} onPress={onPress} accessibilityRole="button"
    accessibilityState={{ selected, disabled }}>{content}</Pressable> : <View style={style}>{content}</View>;
}

const levels = [12, 16, 25, 15, 29, 38, 25, 19, 31, 43, 31, 16, 20, 32, 44, 34, 22, 27, 39, 29, 17, 23, 33, 21, 13];
export function VoiceBar({ openMenu, active = false }: { openMenu: () => void; active?: boolean }) {
  const { top, scale } = useFrame();
  const theme = useHeluxTheme();
  const phase = useLoop(900, active);
  return <Pressable accessibilityRole="button" accessibilityLabel="Open Helux menu" onPress={openMenu}
    style={[styles.center, { top: top(34), height: 46 * scale, flexDirection: 'row', gap: 3 }]}>
    {levels.map((height, index) => <Animated.View key={index} style={{
      width: 3, height: height * scale, borderRadius: 3,
      backgroundColor: index % 4 === 0 ? theme.deep : index % 3 === 0 ? theme.light : theme.accent,
      transform: [{ scaleY: active ? phase.interpolate({
        inputRange: [0, .5, 1], outputRange: index % 2 ? [.32, .97, .32] : [1, .35, 1],
      }) : .68 }],
    }} />)}
  </Pressable>;
}

export function duration(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function useCallTimer(connectedAt: number | null) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!connectedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [connectedAt]);
  return duration(connectedAt ? Math.max(0, Math.floor((now - connectedAt) / 1000)) : 0);
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  center: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  button: { alignItems: 'center', justifyContent: 'center', gap: 8, minWidth: 44, minHeight: 44 },
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  glass: { borderRadius: 18, backgroundColor: glass },
  pill: { borderRadius: 999, paddingHorizontal: 13, paddingVertical: 4, flexDirection: 'row', gap: 6,
    alignItems: 'center', justifyContent: 'center' },
});

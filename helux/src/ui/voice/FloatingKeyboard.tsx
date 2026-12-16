import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { PLUS_ZONE } from './HeluxPlus';

/**
 * Helux's own keyboard: no gray tray, no key boxes — just the letters floating over the screen.
 * A key glows softly under your finger. Shift, numbers/symbols, space, delete, send, and ⌄ to put it away.
 */
const LETTERS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const NUMBERS = ['1234567890', '-/:;()$&@"', '.,?!\''];
const SYMBOLS = ['[]{}#%^*+=', '_\\|~<>€£¥•', '.,?!\''];
export const KEYBOARD_HEIGHT = 236;

export function FloatingKeyboard({ onKey, onDelete, onSend, onHide, haptics = true }: {
  onKey: (text: string) => void; onDelete: () => void; onSend: () => void; onHide: () => void; haptics?: boolean;
}) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const [shift, setShift] = useState(true);
  const [mode, setMode] = useState<'abc' | '123' | '#+='>('abc');
  const tick = () => { if (haptics) void Haptics.selectionAsync().catch(() => undefined); };
  const rows = mode === 'abc' ? LETTERS : mode === '123' ? NUMBERS : SYMBOLS;

  const Key = ({ label, value, flex = 1, size = 24, icon, onPress }: {
    label?: string; value?: string; flex?: number; size?: number; icon?: 'arrow-up' | 'backspace-outline' | 'chevron-down' | 'arrow-up-circle';
    onPress?: () => void;
  }) => <Pressable onPress={() => { tick(); if (onPress) onPress(); else if (value) { onKey(value); if (shift && mode === 'abc') setShift(false); } }}
    style={({ pressed }) => ({ flex, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 14,
      backgroundColor: pressed ? `rgba(${theme.rgb},0.28)` : 'transparent' })}>
    {icon ? <Ionicons name={icon} size={size} color="rgba(255,255,255,0.86)" />
      : <Text style={{ color: '#FFFFFF', fontSize: size, fontFamily: 'InterRegular', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 }}>{label ?? value}</Text>}
  </Pressable>;

  // Sits just above the plus, which stays on screen.
  return <View style={{ position: 'absolute', left: 0, right: 0, bottom: Math.max(safe.bottom, 8) + PLUS_ZONE - 18, paddingHorizontal: 4, height: KEYBOARD_HEIGHT }}>
    <View style={{ flexDirection: 'row', justifyContent: 'flex-start' }}>
      <Pressable onPress={onHide} hitSlop={10} style={{ paddingHorizontal: 14, paddingVertical: 2 }} accessibilityLabel="Hide keyboard">
        <Ionicons name="chevron-down" size={20} color="rgba(255,255,255,0.55)" />
      </Pressable>
    </View>
    {rows.map((row, r) => <View key={r} style={{ flexDirection: 'row', paddingHorizontal: r === 1 && mode === 'abc' ? 16 : 0 }}>
      {r === 2 && (mode === 'abc'
        ? <Key icon="arrow-up" size={20} flex={1.4} onPress={() => setShift(s => !s)} />
        : <Key label={mode === '123' ? '#+=' : '123'} size={15} flex={1.4} onPress={() => setMode(mode === '123' ? '#+=' : '123')} />)}
      {row.split('').map(ch => { const v = mode === 'abc' && shift ? ch.toUpperCase() : ch; return <Key key={ch} value={v} />; })}
      {r === 2 && <Key icon="backspace-outline" size={22} flex={1.4} onPress={onDelete} />}
    </View>)}
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Key label={mode === 'abc' ? '123' : 'ABC'} size={15} flex={1.4} onPress={() => setMode(mode === 'abc' ? '123' : 'abc')} />
      <Pressable onPress={() => { tick(); onKey(' '); }} style={({ pressed }) => ({ flex: 5, height: 46, justifyContent: 'center', borderRadius: 14,
        backgroundColor: pressed ? `rgba(${theme.rgb},0.22)` : 'transparent' })} accessibilityLabel="Space">
        <View style={{ height: 2, marginHorizontal: 18, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.35)' }} />
      </Pressable>
      <Key icon="arrow-up-circle" size={30} flex={1.4} onPress={onSend} />
    </View>
  </View>;
}

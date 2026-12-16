import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { COMMANDS } from './commands';
import { PLUS_ZONE } from './HeluxPlus';
import { ACTIONS, loadMyCommands, saveMyCommands, type MyCommand } from './myCommands';

/*
 * Commands, the Helux way: each command is its own slim piece of glass, floating up the screen like the texts.
 * Say "slower", "faster" or "stop" to read at your pace. At the top: your own commands — "When I say ___,
 * Helux does ___" — so people own how they talk to their Helux.
 */
const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.66)';
const SPEEDS = [0, 14, 30, 60];

export function CommandsGlass({ speed, onSpeed, onClose, voiceOn, onVoice, onNotice }: {
  speed: 0 | 1 | 2 | 3; onSpeed: (s: 0 | 1 | 2 | 3) => void; onClose: () => void;
  voiceOn: boolean; onVoice: () => void; onNotice: () => void;
}) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [v]);
  const [mine, setMine] = useState<MyCommand[]>(() => loadMyCommands());
  const [making, setMaking] = useState(false);
  const [say, setSay] = useState('');
  const [does, setDoes] = useState('');
  const save = () => {
    if (!say.trim() || !does.trim()) return;
    const next = [...mine.filter(c => c.say.toLowerCase() !== say.trim().toLowerCase()), { say: say.trim(), does: does.trim() }];
    saveMyCommands(next); setMine(next); setSay(''); setDoes(''); setMaking(false);
  };
  const remove = (c: MyCommand) => { const next = mine.filter(x => x !== c); saveMyCommands(next); setMine(next); };

  // The slow float: the list drifts up on its own; touching it pauses, "stop / slower / faster" by voice.
  const scroller = useRef<ScrollView>(null);
  const offset = useRef(0);
  const max = useRef(0);
  useEffect(() => {
    let frame = 0; let last = Date.now();
    const loop = () => {
      const now = Date.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const pxs = making ? 0 : SPEEDS[speed] ?? 0;
      if (pxs && max.current > 0) {
        offset.current = offset.current + pxs * dt;
        if (offset.current > max.current) offset.current = 0;
        scroller.current?.scrollTo({ y: offset.current, animated: false });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [speed, making]);

  const piece = (key: string, title: string, sub: string, right?: React.ReactNode) => <View key={key}
    style={{ borderRadius: 18, paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', overflow: 'hidden',
      borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(255,255,255,0.035)' }}>
    <BlurView intensity={14} tint="light" style={[StyleSheet.absoluteFill, { opacity: 0.22 }]} />
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontFamily: 'SpaceGroteskSemibold', fontSize: 16.5, color: ink }}>{title}</Text>
      <Text style={{ fontFamily: 'InterRegular', fontSize: 13, lineHeight: 18, color: soft }}>{sub}</Text>
    </View>
    {right}
  </View>;
  const label = (t: string) => <Text key={'l' + t} style={{ color: '#9DBBFF', fontSize: 10.5, letterSpacing: 2, fontFamily: 'InterSemibold', marginTop: 10, marginLeft: 4 }}>{t}</Text>;

  return <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 45, opacity: v }]}>
    <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: safe.top + 14, paddingHorizontal: 22 }}>
      <Text style={{ flex: 1, fontFamily: 'SpaceGroteskSemibold', fontSize: 30, color: ink }}>Commands</Text>
      <Pressable onPress={onClose} hitSlop={12} style={{ padding: 4 }} accessibilityLabel="Close"><Ionicons name="close" size={24} color={soft} /></Pressable>
    </View>
    <Text style={{ marginTop: 6, marginHorizontal: 22, color: soft, fontSize: 13 }}>
      {speed ? 'Say “slower”, “faster” or “stop”.' : 'Paused — say “faster” or scroll.'}</Text>
    <ScrollView ref={scroller} showsVerticalScrollIndicator={false}
      onContentSizeChange={(_, h) => { max.current = Math.max(0, h - 420); }}
      onScrollBeginDrag={() => onSpeed(0)}
      onScroll={e => { offset.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={32}
      contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 16, paddingBottom: PLUS_ZONE + safe.bottom + 60, gap: 10 }}>
      {label('YOUR COMMANDS')}
      {mine.map(c => piece('m' + c.say, `“${c.say}”`, c.does,
        <Pressable onPress={() => remove(c)} hitSlop={10} style={{ padding: 6 }} accessibilityLabel={`Remove ${c.say}`}>
          <Ionicons name="close" size={16} color={soft} /></Pressable>))}
      {!making && <Pressable onPress={() => { onSpeed(0); setMaking(true); }} accessibilityRole="button"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 6 }}>
        <Ionicons name="add" size={20} color={ink} />
        <Text style={{ color: ink, fontFamily: 'InterMedium', fontSize: 15 }}>Make your own command</Text>
      </Pressable>}
      {making && <View style={{ gap: 10, paddingVertical: 4 }}>
        <Text style={{ color: soft, fontSize: 13 }}>When I say</Text>
        <TextInput value={say} onChangeText={setSay} placeholder="Let's roll" placeholderTextColor="rgba(255,255,255,0.35)" autoFocus
          style={{ height: 44, borderRadius: 14, paddingHorizontal: 14, color: ink, fontSize: 16, backgroundColor: 'rgba(255,255,255,0.06)' }} />
        <Text style={{ color: soft, fontSize: 13 }}>Helux does</Text>
        <TextInput value={does} onChangeText={setDoes} placeholder="Home, Call Mom, Text Alex…" placeholderTextColor="rgba(255,255,255,0.35)"
          style={{ height: 44, borderRadius: 14, paddingHorizontal: 14, color: ink, fontSize: 16, backgroundColor: 'rgba(255,255,255,0.06)' }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
          {ACTIONS.map(a => <Pressable key={a} onPress={() => setDoes(a)} hitSlop={6}>
            <Text style={{ color: does === a ? ink : soft, fontSize: 13, fontFamily: 'InterMedium' }}>{a}</Text></Pressable>)}
        </View>
        <View style={{ flexDirection: 'row', gap: 22, marginTop: 4 }}>
          <Pressable onPress={save} hitSlop={8}><Text style={{ color: theme.light, fontFamily: 'InterSemibold', fontSize: 15 }}>Save</Text></Pressable>
          <Pressable onPress={() => setMaking(false)} hitSlop={8}><Text style={{ color: soft, fontSize: 15 }}>Cancel</Text></Pressable>
        </View>
      </View>}
      {COMMANDS.flatMap(section => [label(section.group.toUpperCase()),
        ...section.items.map(([s, d]) => piece(section.group + s, s, d))])}
      <View style={{ flexDirection: 'row', gap: 24, marginTop: 14, paddingHorizontal: 4 }}>
        <Pressable onPress={onVoice} hitSlop={8}><Text style={{ color: soft, fontSize: 13 }}>{voiceOn ? 'Turn off voice commands' : 'Turn on voice commands'}</Text></Pressable>
        <Pressable onPress={onNotice} hitSlop={8}><Text style={{ color: soft, fontSize: 13 }}>AI notice</Text></Pressable>
      </View>
    </ScrollView>
  </Animated.View>;
}

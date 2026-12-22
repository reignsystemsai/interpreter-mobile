import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { GlassPane } from './CallGlass';
import { again, againLabel, headline, inList, isOut, placeOf, progress, subline, times, timeOf, wentWrong, type ListView, type Plan, type SentItem } from './callList';

/*
 * The list: calls and texts that go out together. One pane, one approval. The same glass shows it waiting for his yes,
 * scheduled, going out, and how each one went. No boxes around the lines.
 */
const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.62)';

export function ListGlass({ view, onClose, onYes, onCancel, onTakeOff, onAgain }: { view: ListView; onClose: () => void; onYes: () => void; onCancel: () => void; onTakeOff: (item: SentItem) => void; onAgain: (plan: Plan) => void }) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const glow = { textShadowColor: `rgba(${theme.rgb},0.95)`, textShadowRadius: 7, textShadowOffset: { width: 0, height: 0 }, padding: 14, margin: -14 };
  const list = view.stage === 'saved' ? view.list : undefined, plan = view.stage === 'ready' ? view.plan : undefined;
  const items = list ? inList(list) : [], rows = plan ? plan.items : items;
  const at = times(plan ? plan.run_at : list!.run_at, plan ? plan.tz : list!.tz, rows);
  const over = list?.status === 'done' || list?.status === 'cancelled', retry = list?.status === 'done' ? again(list) : undefined;
  const waiting = items.some(i => i.status === 'waiting');
  const button = (label: string, press: () => void, main: boolean) => <Pressable key={label} onPress={press} accessibilityRole="button"
    style={({ pressed }) => ({ ...(main ? { flex: 1 } : {}), minHeight: 52, paddingHorizontal: 22, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: main ? theme.accent : `rgba(${theme.rgb},0.16)`, opacity: pressed ? 0.7 : 1 })}>
    <Text numberOfLines={1} style={{ color: ink, fontFamily: main ? 'InterSemibold' : 'InterMedium', fontSize: 17 }}>{label}</Text></Pressable>;
  const buttons = plan ? [button(!plan.run_at ? 'Send now' : rows.length > 1 ? `Schedule all ${rows.length}` : 'Schedule it', onYes, true), button('Cancel', onCancel, false)]
    : retry ? [button(againLabel(retry), () => onAgain(retry), true)]
    : waiting ? [button(list?.status === 'running' ? 'Stop the rest' : 'Cancel all', onCancel, false)] : [];

  return <GlassPane moving={!over}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 10 }}>
      <View style={{ flex: 1, gap: 5 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 9 }}>
          <Text style={[{ color: theme.light, fontFamily: 'InterSemibold', fontSize: 13 }, glow]}>{headline(view)}</Text>
          <Text style={{ color: soft, fontFamily: 'InterMedium', fontSize: 13, fontVariant: ['tabular-nums'] }}>{subline(view)}</Text>
        </View>
        <Text numberOfLines={1} style={[{ color: ink, fontFamily: 'SpaceGroteskSemibold', fontSize: 25, letterSpacing: -0.3 }, glow]}>{plan?.label ?? list!.label}</Text>
      </View>
      {!plan && <Pressable onPress={onClose} hitSlop={14} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel="Hide the list"><Ionicons name="chevron-down" size={24} color={soft} /></Pressable>}
    </View>
    <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 8, paddingBottom: 20, gap: 20 }}>
      {rows.map((row, n) => {
        const item = items[n], out = item && isOut(item), bad = item && wentWrong(item);
        return <View key={item?.id ?? n} style={{ flexDirection: 'row', gap: 12 }}>
          <Ionicons name={row.kind === 'call' ? 'call-outline' : 'chatbubble-outline'} size={19} color={theme.light} style={{ marginTop: 2 }} accessibilityLabel={row.kind === 'call' ? 'Call' : 'Text'} />
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
              <Text numberOfLines={1} style={[{ flex: 1, color: ink, fontFamily: 'SpaceGroteskSemibold', fontSize: 17.5 }, { textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 4 }]}>{row.name}</Text>
              {!!at[n] && !out && <Text style={{ color: theme.light, fontFamily: 'InterMedium', fontSize: 13, fontVariant: ['tabular-nums'] }}>{at[n]}</Text>}
              {list?.status === 'scheduled' && items.length > 1 && <Pressable onPress={() => onTakeOff(item!)} hitSlop={14} accessibilityRole="button" accessibilityLabel={`Take ${row.name} off the list`}><Ionicons name="close" size={18} color={soft} /></Pressable>}
            </View>
            {(plan || !out) && <Text style={{ color: soft, fontFamily: 'InterRegular', fontSize: 13, fontVariant: ['tabular-nums'] }}>{row.phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3')}</Text>}
            <Text style={{ color: bad ? '#FFC2C8' : out ? '#DCE7FF' : ink, fontFamily: 'InterRegular', fontSize: 16, lineHeight: 23, textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 4 }}>{item ? progress(item) : row.message}</Text>
          </View>
        </View>;
      })}
    </ScrollView>
    {buttons.length > 0 && <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 8, paddingBottom: Math.max(20, safe.bottom - 6) }}>{buttons}</View>}
  </GlassPane>;
}

/** The list, collapsed: one small pane above the plus, there until it has gone out. */
export function ListTab({ view, onOpen }: { view: Extract<ListView, { stage: 'saved' }>; onOpen: () => void }) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const l = view.list;
  return <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open ${l.label}`}
    style={({ pressed }) => ({ position: 'absolute', alignSelf: 'center', bottom: safe.bottom + 84, maxWidth: '86%', minHeight: 48, borderRadius: 24, overflow: 'hidden', zIndex: 61,
      flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 20, backgroundColor: `rgba(${theme.rgb},0.16)`, opacity: pressed ? 0.6 : 1 })}>
    <BlurView intensity={26} tint="dark" style={StyleSheet.absoluteFill} />
    <Text style={{ color: theme.light, fontFamily: 'InterSemibold', fontSize: 14 }}>{headline(view)}</Text>
    <Text numberOfLines={1} style={{ color: ink, fontFamily: 'InterMedium', fontSize: 15, flexShrink: 1 }}>{l.status === 'scheduled' ? `${timeOf(Date.parse(l.run_at), l.tz)} ${placeOf(l.tz)}, ${inList(l).length} to go out` : subline(view)}</Text>
    <Ionicons name="chevron-up" size={18} color={soft} />
  </Pressable>;
}

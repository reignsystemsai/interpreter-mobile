import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import type { PlaceCard } from '../workspace/helixCore';
import { PLUS_ZONE } from './HeluxPlus';

/*
 * "Helux, find a restaurant near me" — the frost comes over Helux on the home screen and the results float up as
 * the same big boxes as Contacts (Favorites / Business / Personal). Tap a box for the map; the arrow gives
 * directions. Keep talking to narrow it: "only four stars and up", "closer", "directions to the first one".
 */
export type Places = { question: string; speech: string; cards: PlaceCard[]; busy?: boolean; live?: string };
const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.68)';
const directionsUrl = (c: PlaceCard) => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(c.place || c.title);

export function PlacesGlass({ places, onClose, listening }: { places: Places; onClose: () => void; listening?: boolean }) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [v]);
  return <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 35, opacity: v }]}>
    <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: safe.top + 10, paddingHorizontal: 18 }}>
      <Text style={{ flex: 1, color: ink, fontFamily: 'SpaceGroteskSemibold', fontSize: 22 }} numberOfLines={1}>{places.question}</Text>
      <Pressable onPress={onClose} hitSlop={12} style={{ padding: 4 }} accessibilityLabel="Close"><Ionicons name="close" size={24} color={soft} /></Pressable>
    </View>
    <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 14, paddingBottom: PLUS_ZONE + safe.bottom + 30, gap: 14 }} showsVerticalScrollIndicator={false}>
      <Text style={{ color: '#9DBBFF', fontSize: 11, letterSpacing: 2, fontFamily: 'InterSemibold' }}>HELUX</Text>
      <Text style={{ color: ink, fontSize: 16, lineHeight: 22 }}>{places.busy ? 'Looking…' : places.speech}</Text>
      {listening && !places.busy && <Text style={{ color: soft, fontSize: 14 }}>Listening… just keep talking.</Text>}
      {!!places.live && <View style={{ alignSelf: 'flex-end', maxWidth: '86%', paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, borderBottomRightRadius: 6,
        backgroundColor: `rgba(${theme.rgb},0.85)` }}><Text style={{ color: ink, fontSize: 15.5 }}>{places.live}</Text></View>}
      {places.cards.map((c, i) => <Pressable key={i} onPress={() => { if (c.url) void Linking.openURL(c.url); }}
        accessibilityRole="button" accessibilityLabel={`${c.title}. Open the map`}
        style={({ pressed }) => ({ borderRadius: 26, paddingHorizontal: 22, paddingVertical: 18, flexDirection: 'row', alignItems: 'center',
          backgroundColor: pressed ? `rgba(${theme.rgb},0.22)` : 'rgba(255,255,255,0.06)', opacity: places.busy ? 0.5 : 1 })}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontFamily: 'SpaceGroteskSemibold', fontSize: 21, color: ink }} numberOfLines={2}>{c.title}</Text>
          {c.details.map((d, k) => <Text key={k} style={{ fontFamily: 'InterRegular', fontSize: 13.5, lineHeight: 18, color: soft }}>{d}</Text>)}
        </View>
        {!!(c.place || c.url) && <Pressable onPress={() => { void Linking.openURL(directionsUrl(c)); }} hitSlop={10} style={{ padding: 8 }} accessibilityLabel={`Directions to ${c.title}`}>
          <Ionicons name="navigate-outline" size={26} color={ink} />
        </Pressable>}
      </Pressable>)}
    </ScrollView>
  </Animated.View>;
}

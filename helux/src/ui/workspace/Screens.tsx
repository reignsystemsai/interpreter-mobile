import Ionicons from '@expo/vector-icons/Ionicons';
import { type InterpreterContact } from '@reign/phone-engine';
import { FlatList, Image, Linking, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { Backdrop, Copy, Label, muted, styles, TileButton, useFrame } from '../folder2/Design';
import { Action } from '../folder2/Sheets';
import { HomeGlance } from '../voice/HomeGlance';

export function HomeScreen({ glance, docked, dockAt, away, small, intro, mic, speaking, level, onListen, onAgents, onMenu, pressed, onHold, holdDocked }: {
  glance?: { timeZone: string; hour24: boolean; hidden: boolean; onHidden: (hidden: boolean) => void };
  docked?: boolean; dockAt?: { y: number; scale: number }; away?: boolean; small?: boolean; intro: boolean; mic: boolean; speaking: boolean; level: number;
  onListen: () => void; onAgents: () => void; onMenu: () => void;
  /** Hold the H to talk: true on press-in, false on release. */
  pressed?: boolean; onHold?: (down: boolean) => void;
  /** He can still be held to talk while he's docked (over a live call). */
  holdDocked?: boolean;
}) {
  const theme = useHeluxTheme();
  const { bottom } = useFrame();
  const red = theme.accent === '#D22630';
  return <Backdrop orb={{
    big: 1.8, label: red ? 'HELUX' : 'H', fontPx: red ? 205 : 560, square: !red,
    intro, talking: mic || speaking, level, dock: docked, dockY: dockAt?.y, dockScale: dockAt?.scale, gone: away, tiny: small, offsetY: 46, pressed,
  }}>
    {onHold && !docked && !away && !small && <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Hold to talk to Helux" onPressIn={() => onHold(true)} onPressOut={() => onHold(false)}
        style={{ width: 240, height: 240, borderRadius: 120, marginTop: 92 }} />
    </View>}
    {onHold && docked && holdDocked && dockAt && <Pressable accessibilityRole="button" accessibilityLabel="Hold to talk to Helux" onPressIn={() => onHold(true)} onPressOut={() => onHold(false)}
      style={{ position: 'absolute', alignSelf: 'center', top: dockAt.y - 70, width: 140, height: 140, borderRadius: 70 }} />}
    {!docked && !away && !small && <HomeGlance timeZone={glance?.timeZone} hour24={glance?.hour24} hidden={glance?.hidden} onHidden={glance?.onHidden} />}
  </Backdrop>;
}

export function AgentsScreen({ onMenu, onRecent, onInbox, onCompose, onEmail, onReport }: {
  onMenu: () => void; onRecent: () => void; onInbox: () => void; onCompose: () => void;
  onEmail: () => void; onReport: () => void;
}) {
  const { top, bottom } = useFrame();
  return <Backdrop>
    <View style={{ flex: 1, paddingTop: top(112), paddingHorizontal: 18, gap: 14 }}>
      <Label>CALLS · TEXTS · EMAIL</Label>
      <View style={[styles.glass, styles.row, { justifyContent: 'space-around', paddingVertical: 16 }]}>
        <TileButton icon="call" size={54} label="Calls" onPress={onRecent} />
        <TileButton icon="chatbubble-outline" size={54} label="New text" onPress={onCompose} />
        <TileButton icon="mail-outline" size={54} label="Email" onPress={onEmail} />
      </View>
      <Action onPress={onInbox}>Text inbox</Action>
      <Action onPress={onReport}>Agents report</Action>
    </View>
  </Backdrop>;
}

export function ContactsScreen({ contacts, photos, permission, busy, onContact, onAllow }: {
  contacts: readonly InterpreterContact[]; photos: Readonly<Record<string, string>>;
  permission: ReturnType<typeof import('@reign/phone-engine').useContacts>['permission'];
  busy: boolean; onContact: (contact: InterpreterContact) => void; onAllow: () => void;
}) {
  const safe = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingBottom: safe.bottom }}>
    {permission === 'blocked'
      ? <Action onPress={() => { void Linking.openSettings(); }}>Open Settings to allow contacts</Action>
      : permission !== 'granted' && <Action disabled={busy} onPress={onAllow}>Allow contacts</Action>}
    <FlatList data={contacts} keyExtractor={item => item.id} contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
      ListEmptyComponent={permission === 'granted' ? <Copy color={muted}>No contacts found</Copy> : null}
      renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => onContact(item)}
        style={[styles.row, styles.glass, { padding: 10, minHeight: 58, gap: 12 }]}>
        {photos[item.id]
          ? <Image source={{ uri: photos[item.id] }} style={{ width: 42, height: 42, borderRadius: 21 }} />
          : <Ionicons name="person-circle-outline" color="#B5C6F0" size={42} />}
        <View style={{ flex: 1 }}>
          <Copy medium lines={1}>{item.displayName}</Copy>
          {item.phoneNumbers[0] && <Copy size={12} color={muted}>{item.phoneNumbers[0].value}</Copy>}
        </View>
        <Ionicons name="chevron-forward" color={muted} size={18} />
      </Pressable>} />
  </View>;
}

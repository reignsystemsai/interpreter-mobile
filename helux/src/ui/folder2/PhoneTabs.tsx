import Ionicons from '@expo/vector-icons/Ionicons';
import { DIAL_KEYS, type CallingProfile, type CallLanguage, type useCallHistory, type useKeypad } from '@reign/phone-engine';
import { useState, type PropsWithChildren } from 'react';
import { FlatList, Image, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { formatIncompletePhoneNumber } from 'libphonenumber-js';
import { useHeluxTheme, type HeluxColor } from '../theme';
import { Backdrop, Copy, danger, duration, GalaxyTile, glass, Label, muted, Pill, styles, TileButton, useFrame, VoiceBar } from './Design';
import { languageLabel } from './CallScreens';

export type Preferences = {
  color: HeluxColor;
  haptics: boolean;
  openingSound: boolean;
  voiceCommands: boolean;
  /** Helux has asked for the microphone at least once on this install (turns listening on for older installs). */
  voiceAsked: boolean;
  preferredName: string;
  language: CallLanguage;
  /** Helux has given his first-open greeting ("My name is Helux. Is it okay if I show you around?"). */
  toured: boolean;
  /** Clock: 'auto' or an IANA zone like 'America/New_York'. */
  timeZone: string;
  hour24: boolean;
  /** Home: date / time / weather tucked away. */
  glanceHidden: boolean;
  /** Contacts open only after Face ID / fingerprint. */
  contactsLocked: boolean;
  /** AI-assisted business calls: Helux listens, coaches, and writes call notes. */
  aiCalls: boolean;
};

type TabProps = { openMenu: () => void; listening: boolean };
type Recent = ReturnType<typeof useCallHistory>[number];

export type CallDetail = { media: 'voice' | 'video' | 'translator'; seconds?: number };
type Filter = 'All' | 'Missed' | 'Encrypted' | 'Translator';
const filters: readonly Filter[] = ['All', 'Missed', 'Encrypted', 'Translator'];
const translatorSuffix = ' · Translator';
const arrows = { incoming: 'arrow-down-outline', missed: 'arrow-down-outline', outgoing: 'arrow-up-outline' } as const;

function recentName(call: Recent) {
  return call.label.endsWith(translatorSuffix) ? call.label.slice(0, -translatorSuffix.length) : call.label;
}

export function RecentsScreen({ openMenu, listening, calls, details, onCallback, disabled }: TabProps & {
  calls: readonly Recent[]; details: Readonly<Record<string, CallDetail>>;
  onCallback: (call: Recent, media: CallDetail['media'], name: string) => void; disabled: boolean;
}) {
  const [filter, setFilter] = useState<Filter>('All');
  const { top, bottom } = useFrame();
  const media = (call: Recent) => details[call.id]?.media ?? (call.label.endsWith(translatorSuffix) ? 'translator' : 'voice');
  const visible = calls.filter(call => filter === 'All' || (filter === 'Missed' && call.kind === 'missed')
    || (filter === 'Translator' && media(call) === 'translator') || (filter === 'Encrypted' && media(call) !== 'translator'));
  return <Backdrop>
    <View style={{ flex: 1, paddingTop: top(112), paddingBottom: bottom(90), paddingHorizontal: 18 }}>
      <Label style={{ marginLeft: 4, marginBottom: 9 }}>RECENTS</Label>
      <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginBottom: 6 }]}>
        {filters.map(value => <Pill key={value} selected={filter === value} onPress={() => setFilter(value)}>{value}</Pill>)}
      </View>
      <FlatList data={visible} keyExtractor={item => item.id}
        ListEmptyComponent={<Copy color={muted} size={13} style={{ margin: 10 }}>{filter === 'All' ? 'No recent calls' : 'No matching calls'}</Copy>}
        renderItem={({ item }) => {
          const missed = item.kind === 'missed';
          const name = recentName(item);
          const type = media(item);
          const seconds = details[item.id]?.seconds;
          const time = new Date(item.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          const descriptor = missed ? 'Missed' : type === 'voice' ? 'Voice' : type === 'video' ? 'Video' : 'Translator';
          return <View style={[styles.row, { paddingVertical: 9, paddingLeft: 10, paddingRight: 6, gap: 10 }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Copy medium size={14.5} color={missed ? '#FF6A74' : '#FFF'} lines={1}>{name}</Copy>
              <View style={[styles.row, { gap: 5 }]}>
                <Ionicons name={arrows[item.kind]} size={12} color={missed ? '#FF6A74' : muted} />
                <Copy size={12} color={muted} lines={1}>{descriptor}{seconds === undefined ? '' : ` ${duration(seconds)}`} · {time}</Copy>
              </View>
            </View>
            <TileButton label={`Call ${name} back`} icon="call" hideLabel size={40}
              disabled={disabled || !item.phone} onPress={() => onCallback(item, type, name)} />
          </View>;
        }} />
    </View>
    <VoiceBar openMenu={openMenu} active={listening} />
  </Backdrop>;
}

const letters: Record<string, string> = { '2': 'ABC', '3': 'DEF', '4': 'GHI', '5': 'JKL', '6': 'MNO',
  '7': 'PQRS', '8': 'TUV', '9': 'WXYZ', '0': '+' };

export function KeypadScreen({ openMenu, listening, keypad, onCall, onAddContact, onOptions, tap, disabled }: TabProps & {
  keypad: ReturnType<typeof useKeypad>; onCall: () => void; onAddContact: () => void;
  onOptions: () => void; tap: () => void; disabled: boolean;
}) {
  const { scale, top } = useFrame();
  const theme = useHeluxTheme();
  const keySize = 76 * scale;
  return <Backdrop>
    <View style={[styles.center, { top: top(132), gap: 2, paddingHorizontal: 14 }]}>
      <Copy title size={34 * scale} color="#FFF" lines={1} style={{ letterSpacing: 1.2, minHeight: 42 * scale }}>
        {formatIncompletePhoneNumber(keypad.number, 'US') || keypad.number}
      </Copy>
      <Pressable accessibilityRole="button" disabled={!keypad.number} onPress={onAddContact} style={local.textButton}>
        <Copy size={13} color={keypad.number ? theme.light : muted}>Add to contacts</Copy>
      </Pressable>
    </View>
    <View style={[styles.center, { top: top(232) }]}>
      <View style={{ width: 276 * scale, flexDirection: 'row', flexWrap: 'wrap',
        justifyContent: 'space-between', rowGap: 18 * scale }}>
        {DIAL_KEYS.filter(key => key !== '+').map(key => <Pressable key={key} accessibilityRole="button"
          accessibilityLabel={key === '0' ? '0, hold for plus' : key}
          onPress={() => { tap(); keypad.pressKey(key); }}
          onLongPress={key === '0' ? () => { tap(); keypad.pressKey('+'); } : undefined}
          style={({ pressed }) => [local.key, { width: keySize, height: keySize, borderRadius: keySize,
            backgroundColor: pressed ? `rgba(${theme.rgb},.25)` : glass }]}>
          <Copy title size={29 * scale} color="#FFF">{key}</Copy>
          {letters[key] ? <Copy size={9 * scale} color={muted} medium style={{ letterSpacing: 2 }}>{letters[key]}</Copy> : null}
        </Pressable>)}
      </View>
    </View>
    <View style={[styles.center, { top: top(612), flexDirection: 'row', gap: 15 }]}>
      <View style={{ width: 45 }} />
      <TileButton label="Call" icon="call" size={74 * scale} disabled={disabled} onPress={onCall}
        onLongPress={onOptions} hideLabel />
      <Pressable accessibilityRole="button" accessibilityLabel="Delete digit" onPress={() => { tap(); keypad.backspace(); }}
        onLongPress={() => keypad.setNumber('')} disabled={!keypad.number} style={[local.textButton, { width: 45 }]}>
        <Ionicons name="backspace-outline" size={26} color={keypad.number ? '#E8EAF0' : '#697186'} />
      </Pressable>
    </View>
    <VoiceBar openMenu={openMenu} active={listening} />
  </Backdrop>;
}

function Group({ label, children }: PropsWithChildren<{ label: string }>) {
  return <View>
    <Label style={{ marginTop: 14, marginBottom: 6, marginLeft: 6, fontSize: 10.5 }}>{label}</Label>
    <View style={styles.glass}>{children}</View>
  </View>;
}

function Setting({ label, detail, value, onPress, children }: PropsWithChildren<{
  label: string; detail?: string; value?: string; onPress?: () => void;
}>) {
  const body = <>
    <View style={{ flex: 1, gap: 2 }}>
      <Copy size={14.5} medium color="#FFF">{label}</Copy>
      {detail && <Copy size={12} color={muted}>{detail}</Copy>}
    </View>
    {value && <Copy color={muted} size={12.5}>{value}</Copy>}
    {children}
    {onPress && <Ionicons name="chevron-forward" color={muted} size={16} />}
  </>;
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={local.setting}>{body}</Pressable>
    : <View style={local.setting}>{body}</View>;
}

export function SettingsScreen({ version, openMenu, listening, profile, preferences, update, profilePhoto, disabled, onProfile, onImportPhoto, onMemory, onTutorial,
   onLanguage, onEncryption, onVoice, onSignOut, onClock }: TabProps & {
  version: string; profile: CallingProfile | null; preferences: Preferences; update: (changes: Partial<Preferences>) => void;
  profilePhoto?: string; disabled: boolean; onProfile: () => void; onImportPhoto: () => void; onMemory: () => void; onTutorial: () => void;
  onLanguage: () => void; onEncryption: () => void; onVoice: () => void; onSignOut: () => void; onClock: () => void;
}) {
  const { top, bottom } = useFrame();
  const theme = useHeluxTheme();
  const preferred = preferences.preferredName || profile?.firstName || 'Helux';
  return <Backdrop>
    <ScrollView style={{ marginTop: top(104) }} contentContainerStyle={{ paddingTop: 8, paddingHorizontal: 18,
      paddingBottom: bottom(130) }} keyboardShouldPersistTaps="handled">
      <Label style={{ marginLeft: 4, marginBottom: 10 }}>SETTINGS</Label>
      {profile && <Pressable accessibilityRole="button" accessibilityLabel="Edit preferred name"
        onPress={onProfile} style={[styles.row, styles.glass, { gap: 14, padding: 14 }]}>
        {profilePhoto ? <Image source={{ uri: profilePhoto }} style={{ width: 54, height: 54, borderRadius: 27 }} />
          : <GalaxyTile icon={preferred.charAt(0).toUpperCase()} size={54} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Copy title size={17} color="#FFF" lines={1}>{profile.displayName}</Copy>
          <Copy size={12.5} color={muted}>{profile.phoneE164} · Helux calls you “{preferred}”</Copy>
        </View>
        <Ionicons name="chevron-forward" size={15} color={muted} />
      </Pressable>}
      {profile && <Pressable accessibilityRole="button" onPress={onImportPhoto} disabled={disabled} style={local.setting}>
        <Copy color={theme.light}>{profilePhoto ? 'Change profile photo' : 'Import profile photo'}</Copy>
      </Pressable>}
      <Group label="LOOK & FEEL">
        <Setting label="Color" detail="Blue or red Helux">
          {(['blue', 'red'] as const).map(color => <Pressable key={color} accessibilityRole="radio"
            accessibilityLabel={color === 'blue' ? 'Blue Helux' : 'Red Helux'} accessibilityState={{ checked: preferences.color === color }}
            onPress={() => update({ color })} style={local.swatchHit}>
            <View style={[local.swatch, { backgroundColor: color === 'blue' ? '#2F6BFF' : danger,
              borderColor: preferences.color === color ? '#FFF' : 'transparent' }]} />
          </Pressable>)}
        </Setting>
        <Setting label="Opening sound"><Switch accessibilityLabel="Opening sound" value={preferences.openingSound}
          trackColor={{ true: theme.accent }} onValueChange={openingSound => update({ openingSound })} /></Setting>
        <Setting label="Haptics"><Switch accessibilityLabel="Haptics" value={preferences.haptics}
          trackColor={{ true: theme.accent }} onValueChange={haptics => update({ haptics })} /></Setting>
      </Group>
      <Group label="PRIVACY">
        <Setting label="Lock contacts" detail="Face ID or fingerprint to open"><Switch accessibilityLabel="Lock contacts with Face ID or fingerprint"
          value={preferences.contactsLocked} trackColor={{ true: theme.accent }} onValueChange={contactsLocked => update({ contactsLocked })} /></Setting>
      </Group>
      <Group label="CLOCK">
        <Setting label="Time zone & alarms" value="Set" onPress={onClock} />
      </Group>
      <Group label="HELUX">
        <Setting label="Voice" value="Cedar" onPress={onVoice} />
        <Setting label="What Helux remembers" value="Manage" onPress={onMemory} />
        <Setting label="Voice commands" value="Tutorial" onPress={onTutorial} />
        <Setting label="Version" value={version} />
      </Group>
      <Group label="CALLS">
        <Setting label="Encrypted by default" onPress={onEncryption}>
          <Ionicons name="lock-closed-outline" color={theme.light} size={16} />
        </Setting>
        <Setting label="Translator language" value={languageLabel(preferences.language)} onPress={onLanguage} />
      </Group>
      {profile && <Pressable accessibilityRole="button" onPress={onSignOut} disabled={disabled} style={local.signOut}>
        <Copy medium size={14.5} color="#FF6A74">Sign out</Copy>
      </Pressable>}
    </ScrollView>
    <VoiceBar openMenu={openMenu} active={listening} />
  </Backdrop>;
}

const local = StyleSheet.create({
  key: { justifyContent: 'center', alignItems: 'center' },
  textButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  setting: { minHeight: 46, paddingHorizontal: 14, paddingVertical: Platform.OS === 'android' ? 4 : 7,
    flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatchHit: { width: 39, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 24, height: 24, borderRadius: 24, borderWidth: 2 },
  signOut: { marginTop: 18, height: 46, borderRadius: 16, backgroundColor: '#D226301F',
    alignItems: 'center', justifyContent: 'center' },
});

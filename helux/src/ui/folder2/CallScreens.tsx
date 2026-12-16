import { VideoView } from '@livekit/react-native';
import { type CallLanguage, type CallState } from '@reign/phone-engine';
import { useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useHeluxTheme } from '../theme';
import { Backdrop, Copy, Label, muted, Pill, styles, TileButton, useCallTimer, useFrame } from './Design';

type ActiveProps = { call: CallState; name: string; busy: boolean; onEnd: () => void };
type MediaProps = ActiveProps & { onMute: () => void; onTranslate: () => void; translateDisabled: boolean };
type AudioProps = MediaProps & { onSpeaker: () => void };

export function IncomingScreen({ call, name, busy, onAnswer, onDecline, onMessage, onRemind, level, encrypted }: {
  call: CallState; name: string; busy: boolean; level: number; encrypted: boolean;
  onAnswer: () => void; onDecline: () => void; onMessage: () => void; onRemind: () => void;
}) {
  const frame = useFrame();
  return <Backdrop orb={{ big: 2.6, mode: 'top', topPx: 230, label: 'H', fontPx: 560, square: true, talking: true, intro: true, level }}>
    <View style={[styles.center, { top: frame.top(430), gap: 8, paddingHorizontal: 20 }]}>
      <Label>INCOMING CALL</Label>
      <Copy title size={34} color="#FFF" lines={1}>{name}</Copy>
      {call.remotePhone ? <Copy color={muted}>Mobile · {call.remotePhone}</Copy> : null}
      {encrypted && <Pill selected icon="lock-closed-outline">Encrypted</Pill>}
    </View>
    <View style={[styles.center, { bottom: frame.bottom(150), flexDirection: 'row', gap: 14 }]}>
      <Pill icon="chatbubble-outline" disabled={busy || !call.remotePhone} onPress={onMessage}>Message</Pill>
      <Pill icon="time-outline" disabled={busy || !call.remotePhone} onPress={onRemind}>Remind me</Pill>
    </View>
    <View style={[styles.center, { bottom: frame.bottom(44), flexDirection: 'row',
      justifyContent: 'space-around', paddingHorizontal: 40 }]}>
      <TileButton label="Decline" icon="call" size={72 * frame.scale} red disabled={busy} onPress={onDecline} />
      <TileButton label="Answer" icon="call" size={72 * frame.scale} pulse disabled={busy} onPress={onAnswer} />
    </View>
  </Backdrop>;
}

function callStatus(call: CallState, timer: string) {
  switch (call.status) {
    case 'ringing': return 'Calling…';
    case 'connecting': return 'Connecting…';
    case 'reconnecting': return 'Reconnecting…';
    case 'ended': return 'Call ended';
    default: return timer;
  }
}

export function VoiceCallScreen({ call, name, busy, translateDisabled, level, onEnd, onMute, onSpeaker,
  onVideo, onText, onAdd, onTranslate }: AudioProps & {
  level: number; onVideo: () => void; onText: () => void; onAdd: () => void;
}) {
  const frame = useFrame();
  const timer = useCallTimer(call.connectedAt);
  const disabled = busy || call.status !== 'connected';
  const controls = [
    { label: call.muted ? 'Unmute' : 'Mute', icon: call.muted ? 'mic-off-outline' : 'mic-outline', selected: call.muted, onPress: onMute },
    { label: 'Speaker', icon: 'volume-high-outline', selected: call.speakerEnabled, onPress: onSpeaker },
    { label: 'Video', icon: 'videocam-outline', onPress: onVideo },
    { label: 'Text', icon: 'chatbubble-outline', onPress: onText },
    { label: 'Add call', icon: 'add', onPress: onAdd },
    { label: 'Translate', icon: 'language-outline', onPress: onTranslate },
  ] as const;
  return <Backdrop orb={{ big: 2.2, mode: 'top', topPx: 200, label: 'H', fontPx: 560, square: true, talking: true, level }}>
    <View style={[styles.center, { top: frame.top(380), gap: 8, paddingHorizontal: 20 }]}>
      <Copy title size={30} color="#FFF" lines={1}>{name}</Copy>
      <Copy title size={15} color="#C9D6FF" style={{ letterSpacing: 1.2 }}>{callStatus(call, timer)}</Copy>
      <Pill selected icon="lock-closed-outline">Encrypted</Pill>
    </View>
    <View style={{ position: 'absolute', left: 34, right: 34, top: frame.top(520), flexDirection: 'row',
      flexWrap: 'wrap', rowGap: 26 * frame.scale }}>
      {controls.map(control => <View key={control.icon} style={{ width: '33.333%', alignItems: 'center' }}>
        <TileButton label={control.label} icon={control.icon} size={54 * frame.scale}
          selected={'selected' in control ? control.selected : undefined}
          disabled={disabled || (control.label === 'Translate' && translateDisabled)} onPress={control.onPress} />
      </View>)}
    </View>
    <View style={[styles.center, { bottom: frame.bottom(40) }]}>
      <TileButton label="End" icon="call" size={64 * frame.scale} red onPress={onEnd} />
    </View>
  </Backdrop>;
}

export function VideoCallScreen({ call, name, busy, translateDisabled, onEnd, onMute, onFlip, onCamera, onTranslate }: MediaProps & {
  onFlip: () => void; onCamera: () => void;
}) {
  const frame = useFrame();
  const timer = useCallTimer(call.connectedAt);
  const disabled = busy || call.status !== 'connected';
  return <Backdrop>
    {call.remoteVideoTrack
      ? <VideoView style={StyleSheet.absoluteFillObject} videoTrack={call.remoteVideoTrack} objectFit="cover" zOrder={0} />
      : <View style={local.videoPlaceholder}>
        <Copy color="#9AA3B8" size={12}>{call.status === 'connected' ? 'Waiting for video' : callStatus(call, timer)}</Copy>
      </View>}
    <View style={[styles.glass, { position: 'absolute', top: frame.top(34), left: 18, maxWidth: '56%',
      backgroundColor: '#101626C9', paddingHorizontal: 14, paddingVertical: 10, gap: 3 }]}>
      <Copy title size={17} color="#FFF" lines={1}>{name}</Copy>
      <Copy size={12} color="#C9D6FF">{callStatus(call, timer)} · Encrypted</Copy>
    </View>
    <View style={[styles.glass, { position: 'absolute', top: frame.top(34), right: 18, overflow: 'hidden',
      width: 104 * frame.scale, height: 150 * frame.scale, backgroundColor: '#1C2744' }]}>
      {call.localVideoTrack && call.cameraEnabled
        ? <VideoView style={StyleSheet.absoluteFillObject} videoTrack={call.localVideoTrack}
          mirror={call.cameraFacingMode === 'user'} objectFit="cover" zOrder={1} />
        : <View style={local.videoPlaceholder}><Copy color={muted} size={11}>Camera off</Copy></View>}
    </View>
    <View style={[styles.row, styles.glass, { position: 'absolute', bottom: frame.bottom(34), left: 18, right: 18,
      height: Math.max(85, 104 * frame.scale), borderRadius: 28, backgroundColor: '#101626C9',
      justifyContent: 'space-around' }]}>
      <TileButton label="Flip" icon="camera-reverse-outline" size={47 * frame.scale}
        disabled={disabled || !call.cameraEnabled} onPress={onFlip} />
      <TileButton label={call.muted ? 'Unmute' : 'Mute'} icon={call.muted ? 'mic-off-outline' : 'mic-outline'}
        size={47 * frame.scale} selected={call.muted} disabled={disabled} onPress={onMute} />
      <TileButton label="End" icon="call" size={54 * frame.scale} red onPress={onEnd} />
      <TileButton label={call.cameraEnabled ? 'Camera off' : 'Camera on'} icon={call.cameraEnabled ? 'videocam-off-outline' : 'videocam-outline'}
        size={47 * frame.scale} disabled={disabled} onPress={onCamera} />
      <TileButton label="Translate" icon="language-outline" size={47 * frame.scale}
        disabled={disabled || translateDisabled} onPress={onTranslate} />
    </View>
  </Backdrop>;
}

export type Caption = { id: string; mine: boolean; original: string; translation: string };
export function languageLabel(language: CallLanguage) {
  return language === 'Spanish' ? 'Español' : language;
}

export function TranslatorScreen({ call, name, busy, languages, captions, pending, level, onSwap, onEnd, onMute, onSpeaker }: ActiveProps & {
  languages: readonly [CallLanguage, CallLanguage]; captions?: readonly Caption[]; pending: boolean; level: number;
  onSwap: () => void; onMute: () => void; onSpeaker: () => void;
}) {
  const frame = useFrame();
  const theme = useHeluxTheme();
  const timer = useCallTimer(call.connectedAt);
  const scroll = useRef<ScrollView>(null);
  const disabled = busy || call.status !== 'connected';
  return <Backdrop orb={{ big: 1.5, mode: 'top', topPx: 120, label: 'H', fontPx: 560, square: true, talking: true, level }}>
    <View style={[styles.center, { top: frame.top(230), gap: 8, paddingHorizontal: 20 }]}>
      <Copy title size={20} color="#FFF" lines={1}>{name} · {callStatus(call, timer)}</Copy>
      <Pill onPress={onSwap}>{languageLabel(languages[0])} ⇄ {languageLabel(languages[1])}</Pill>
    </View>
    <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
      style={{ position: 'absolute', left: 18, right: 18, top: frame.top(330), bottom: frame.bottom(132) }}
      contentContainerStyle={{ gap: 12 }}>
      {captions?.map(caption => <View key={caption.id} style={[styles.glass, local.caption, {
        alignSelf: caption.mine ? 'flex-end' : 'flex-start',
        backgroundColor: caption.mine ? `rgba(${theme.rgb},.18)` : undefined,
      }]}>
        <Label style={{ fontSize: 10 }}>{caption.mine ? 'YOU' : 'THEM'}</Label>
        <Copy size={16} color="#FFF" style={{ lineHeight: 22 }}>{caption.translation}</Copy>
        <Copy size={12} color={muted} style={{ fontStyle: 'italic' }}>{caption.original}</Copy>
      </View>)}
      {pending && <View accessibilityLabel="Translating" style={[styles.glass, styles.row, {
        alignSelf: 'flex-start', paddingVertical: 12, paddingHorizontal: 16, gap: 5,
      }]}>{[0, 1, 2].map(index => <View key={index} style={{ width: 6, height: 6, borderRadius: 6,
        backgroundColor: theme.light, opacity: 1 - index * .22 }} />)}</View>}
      {!pending && !captions && <Copy size={13} color={muted}>Live captions are unavailable for this call.</Copy>}
    </ScrollView>
    <View style={[styles.center, { bottom: frame.bottom(40), flexDirection: 'row', gap: 30 }]}>
      <TileButton label={call.muted ? 'Unmute' : 'Mute'} icon={call.muted ? 'mic-off-outline' : 'mic-outline'}
        size={49 * frame.scale} selected={call.muted} disabled={disabled} onPress={onMute} />
      <TileButton label="End" icon="call" size={64 * frame.scale} red onPress={onEnd} />
      <TileButton label="Speaker" icon="volume-high-outline" size={49 * frame.scale}
        selected={call.speakerEnabled} disabled={disabled} onPress={onSpeaker} />
    </View>
  </Backdrop>;
}

const local = StyleSheet.create({
  videoPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  caption: { maxWidth: 290, paddingVertical: 12, paddingHorizontal: 14, gap: 5 },
});

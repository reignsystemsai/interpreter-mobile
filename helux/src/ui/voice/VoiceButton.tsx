import { Pressable, Text, View } from 'react-native';
import { glass } from '../folder2/Design';

/** Shown once, after Helux has landed and made his sound: one tap lets him hear you. Gone forever once allowed. */
export function VoiceButton({ onPress, settings }: { onPress: () => void; settings: boolean }) {
  return <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 150, alignItems: 'center', zIndex: 59 }}>
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Turn on Helux voice"
      style={({ pressed }) => [{ backgroundColor: glass, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 26, borderRadius: 30, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={{ fontSize: 18 }}>🎙</Text>
      <Text style={{ color: '#fff', fontSize: 16, fontWeight: '600', letterSpacing: 0.3 }}>{settings ? 'Turn on voice in Settings' : 'Activate voice'}</Text>
    </Pressable>
  </View>;
}

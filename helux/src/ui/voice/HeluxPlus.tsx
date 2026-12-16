import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';
import { styles, useFrame } from '../folder2/Design';

/** The one plus — same spot on every screen — for anyone who'd rather tap than talk. */
export const PLUS_BOTTOM = 76;
export function HeluxPlus({ onPress }: { onPress: () => void }) {
  const { bottom } = useFrame();
  return <View pointerEvents="box-none" style={[styles.center, { bottom: bottom(PLUS_BOTTOM), zIndex: 20 }]}>
    <Pressable accessibilityRole="button" accessibilityLabel="Open Helux menu" onPress={onPress} hitSlop={16}
      style={({ pressed }) => ({ padding: 6, opacity: pressed ? .6 : 1 })}>
      <Ionicons name="add" size={36} color="rgba(255,255,255,0.88)"
        style={{ textShadowColor: 'rgba(255,255,255,0.3)', textShadowRadius: 4 }} />
    </Pressable>
  </View>;
}

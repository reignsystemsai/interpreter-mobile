import type { PropsWithChildren } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Backdrop, Copy, glass, styles } from './Design';

export function Sheet({ title, onClose, children }: PropsWithChildren<{ title: string; onClose: () => void }>) {
  return <Modal animationType="slide" transparent onRequestClose={onClose}>
    <Backdrop>
      <SafeAreaView style={{ flex: 1, paddingHorizontal: 20, paddingTop: 12 }}>
        <View style={[styles.row, { justifyContent: 'space-between', paddingBottom: 10 }]}>
          <Copy title size={25} color="#FFF">{title}</Copy>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 12 }}>
            <Copy medium>Done</Copy>
          </Pressable>
        </View>
        {children}
      </SafeAreaView>
    </Backdrop>
  </Modal>;
}

export function Action({ children, onPress, disabled }: PropsWithChildren<{ onPress: () => void; disabled?: boolean }>) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
    style={[local.action, { opacity: disabled ? .45 : 1 }]}><Copy medium>{children}</Copy></Pressable>;
}

const local = StyleSheet.create({
  action: { borderRadius: 16, minHeight: 46, paddingHorizontal: 16, marginBottom: 8,
    backgroundColor: glass, justifyContent: 'center' },
});

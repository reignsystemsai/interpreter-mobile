import { StyleSheet } from 'react-native';

export const colors = {
  background: '#080A12',
  panel: '#131827',
  border: '#242C40',
  text: '#F4F7FF',
  muted: '#AAB5CF',
  blue: '#2F6BFF',
  lightBlue: '#8EAEFF',
};

export const workspace = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, paddingHorizontal: 18, gap: 12 },
  heading: { fontSize: 26, fontWeight: '700', color: colors.text },
  text: { fontSize: 16, color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
  error: { fontSize: 14, color: '#FF9DA8' },
  input: {
    minHeight: 50, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14,
    backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1,
    color: colors.text, fontSize: 16,
  },
  row: {
    paddingVertical: 13, paddingHorizontal: 14, borderRadius: 14,
    backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, gap: 4,
  },
  action: {
    minHeight: 46, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 11,
    backgroundColor: colors.blue, justifyContent: 'center', alignItems: 'center',
  },
  secondary: {
    minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14,
    borderWidth: 1, borderColor: colors.border, justifyContent: 'center', alignItems: 'center',
  },
  actionText: { color: colors.text, fontSize: 15, fontWeight: '600' },
});

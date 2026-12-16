import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import { CALL_LANGUAGES, LanguageVoiceRow, type CallLanguage, type CallVoice } from './CallLanguageSelection';
import type { TranslationChoices } from './ClassicTranslationSwitch';

const CHOICES_KEY = 'interpreter.translation-switch.choices';
const DEFAULT_CHOICES: TranslationChoices = { callerLanguage: 'English', recipientLanguage: 'Spanish', callerVoice: 'female', recipientVoice: 'male' };
const BLUE = '#075BFF';

function validChoices(value: TranslationChoices | null) {
  return value && CALL_LANGUAGES.includes(value.callerLanguage) && CALL_LANGUAGES.includes(value.recipientLanguage)
    && value.callerLanguage !== value.recipientLanguage
    && (value.callerVoice === 'female' || value.callerVoice === 'male')
    && (value.recipientVoice === 'female' || value.recipientVoice === 'male');
}

export function TranslationSwitchPanel({ onClose, onSwitch }: {
  onClose: () => void;
  onSwitch: (choices: TranslationChoices) => void;
}) {
  const [choices, setChoices] = useState(DEFAULT_CHOICES);
  const [editing, setEditing] = useState<'caller' | 'recipient' | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(CHOICES_KEY).then((value) => {
      const saved = value ? JSON.parse(value) as TranslationChoices : null;
      if (active && saved && validChoices(saved)) setChoices(saved);
    }).catch(() => undefined).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const chooseLanguage = (language: CallLanguage) => {
    if (editing === 'caller') setChoices((previous) => ({ ...previous, callerLanguage: language }));
    if (editing === 'recipient') setChoices((previous) => ({ ...previous, recipientLanguage: language }));
    setEditing(null);
  };
  const chooseVoice = (side: 'caller' | 'recipient', voice: CallVoice) => {
    setChoices((previous) => side === 'caller' ? { ...previous, callerVoice: voice } : { ...previous, recipientVoice: voice });
  };
  const switchCall = () => {
    void SecureStore.setItemAsync(CHOICES_KEY, JSON.stringify(choices)).catch(() => undefined);
    onSwitch(choices);
  };

  return (
    <Modal animationType="fade" onRequestClose={editing ? () => setEditing(null) : onClose} transparent visible>
      <View style={styles.backdrop}><View accessibilityViewIsModal style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>{editing ? (editing === 'caller' ? 'I speak' : 'They speak') : 'Translate call'}</Text>
        {editing ? <>
          <ScrollView style={styles.languages}>
            {CALL_LANGUAGES.map((language) => <Pressable accessibilityRole="button" key={language} onPress={() => chooseLanguage(language)} style={styles.language}>
              <Text style={styles.option}>{language}</Text>
            </Pressable>)}
          </ScrollView>
          <PanelButton label="Back" onPress={() => setEditing(null)} />
        </> : loading ? <Text style={styles.body}>Loading languages…</Text> : <>
          <LanguageVoiceRow label="I speak" language={choices.callerLanguage} onLanguage={() => setEditing('caller')} onVoice={(voice) => chooseVoice('caller', voice)} voice={choices.callerVoice} />
          <LanguageVoiceRow label="They speak" language={choices.recipientLanguage} onLanguage={() => setEditing('recipient')} onVoice={(voice) => chooseVoice('recipient', voice)} voice={choices.recipientVoice} />
          <View style={styles.actions}>
            <PanelButton label="Cancel" onPress={onClose} />
            <PanelButton disabled={choices.callerLanguage === choices.recipientLanguage} label="Switch" onPress={switchCall} primary />
          </View>
        </>}
      </View></View>
    </Modal>
  );
}

export function TranslationSwitchConsent({ onAccept, onDecline, remoteLabel }: {
  onAccept: () => void;
  onDecline: () => void;
  remoteLabel: string;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onDecline} transparent visible>
      <View style={styles.backdrop}><View accessibilityViewIsModal style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>Switch to translated call?</Text>
        <Text style={styles.body}>{remoteLabel ? `${remoteLabel} wants to translate this call.` : 'The other caller wants to translate this call.'}</Text>
        <View style={styles.actions}>
          <PanelButton label="Stay regular" onPress={onDecline} />
          <PanelButton label="Accept" onPress={onAccept} primary />
        </View>
      </View></View>
    </Modal>
  );
}

function PanelButton({ disabled, label, onPress, primary }: { disabled?: boolean; label: string; onPress: () => void; primary?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, primary && styles.primary, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  backdrop: { alignItems: 'center', backgroundColor: 'rgba(8,18,38,0.35)', flex: 1, justifyContent: 'center', padding: 20 },
  panel: { backgroundColor: '#FFFFFF', borderRadius: 22, maxWidth: 420, padding: 18, width: '100%' },
  title: { color: '#101828', fontSize: 22, fontWeight: '800' },
  body: { color: '#344054', fontSize: 16, marginTop: 10 },
  languages: { maxHeight: 250, marginVertical: 8 },
  language: { justifyContent: 'center', minHeight: 44 },
  option: { color: '#101828', fontSize: 16 },
  actions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 16 },
  button: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 12 },
  primary: { backgroundColor: BLUE, borderRadius: 12 },
  disabled: { opacity: 0.45 },
  buttonText: { color: BLUE, fontSize: 16, fontWeight: '700' },
  primaryText: { color: '#FFFFFF' },
});

import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { useContacts } from '@reign/phone-engine';

import { colors, workspace } from './styles';

type Props = { onDial: (phone: string) => void; onText: (phone: string, label: string) => void };

export function ContactsScreen({ onDial, onText }: Props) {
  const { contacts, error, loading, permission, requestAndImport } = useContacts();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [permissionError, setPermissionError] = useState('');
  const matches = useMemo(() => {
    const name = query.trim().toLowerCase();
    const digits = name.replace(/\D/g, '');
    const isNumber = Boolean(digits) && /^[+\d\s().-]+$/.test(name);
    return contacts.filter(contact => !name
      || [contact.displayName, contact.company, ...contact.emailAddresses.map(email => email.value)]
        .some(value => value?.toLowerCase().includes(name))
      || (isNumber && contact.phoneNumbers.some(phone => phone.value.replace(/\D/g, '').includes(digits))));
  }, [contacts, query]);

  async function importContacts() {
    setPermissionError('');
    try {
      await requestAndImport();
    } catch (problem) {
      setPermissionError(problem instanceof Error ? problem.message : 'Contacts could not be imported.');
    }
  }

  return <View style={workspace.content}>
    <Text accessibilityRole="header" style={workspace.heading}>Contacts</Text>
    <TextInput value={query} onChangeText={setQuery} placeholder="Search name, number or email"
      accessibilityLabel="Search contacts" placeholderTextColor={colors.muted}
      autoCorrect={false} autoCapitalize="none" style={workspace.input} />
    {permission !== 'granted' && <Pressable accessibilityRole="button" onPress={importContacts} disabled={loading} style={workspace.action}>
      <Text style={workspace.actionText}>Import phone contacts</Text>
    </Pressable>}
    {loading && <ActivityIndicator accessibilityLabel="Loading contacts" color={colors.lightBlue} />}
    {Boolean(permissionError || error) && <Text accessibilityRole="alert" style={workspace.error}>{permissionError || error}</Text>}
    <FlatList
      data={matches} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled"
      onRefresh={permission === 'granted' ? importContacts : undefined} refreshing={loading}
      contentContainerStyle={{ gap: 8, paddingBottom: 18 }}
      ListEmptyComponent={!loading && permission === 'granted'
        ? <Text style={workspace.muted}>{query.trim() ? 'No matching contacts.' : 'Your phone address book is empty.'}</Text>
        : null}
      renderItem={({ item }) => <View style={workspace.row}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: selected === item.id }}
          onPress={() => setSelected(current => current === item.id ? null : item.id)}>
          <Text style={workspace.text}>{item.displayName}</Text>
          <Text style={workspace.muted}>{item.phoneNumbers[0]?.value || item.emailAddresses[0]?.value || item.company || 'No phone number'}</Text>
        </Pressable>
        {selected === item.id && item.phoneNumbers.map((number, index) => <View key={`${number.value}:${index}`} style={{ gap: 6 }}>
          <Text style={workspace.muted}>{number.label} · {number.value}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Dial ${number.value}`} style={workspace.secondary} onPress={() => onDial(number.value)}>
              <Text style={workspace.actionText}>Dial</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Text ${number.value}`} style={workspace.secondary} onPress={() => onText(number.value, item.displayName)}>
              <Text style={workspace.actionText}>Text</Text>
            </Pressable>
          </View>
        </View>)}
      </View>}
    />
  </View>;
}

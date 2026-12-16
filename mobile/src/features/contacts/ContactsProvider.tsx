import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as Contacts from 'expo-contacts';
import { AppState, PermissionsAndroid, Platform } from 'react-native';

export type ContactValue = { countryCode?: string; label: string; value: string };
export type InterpreterContact = {
  id: string;
  deviceContactId: string | null;
  displayName: string;
  givenName: string | null;
  familyName: string | null;
  company: string | null;
  phoneNumbers: ContactValue[];
  emailAddresses: ContactValue[];
};

type ContactsContextValue = {
  contacts: InterpreterContact[];
  error: string;
  loading: boolean;
  permission: 'checking' | 'undetermined' | 'granted' | 'denied' | 'blocked';
  refresh: () => Promise<void>;
  requestAndImport: () => Promise<void>;
};

type ContactPermission = ContactsContextValue['permission'];

async function readContactPermission(): Promise<ContactPermission> {
  if (Platform.OS === 'android') {
    if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CONTACTS)) return 'granted';
    const result = await Contacts.getPermissionsAsync();
    // Expo may report a combined read/write result. Android's read permission
    // is authoritative because displaying contacts never requires write access.
    return result.canAskAgain ? (result.status === 'denied' ? 'denied' : 'undetermined') : 'blocked';
  }

  const result = await Contacts.getPermissionsAsync();
  if (result.granted || result.status === 'granted') return 'granted';
  if (!result.canAskAgain) return 'blocked';
  return result.status === 'denied' ? 'denied' : 'undetermined';
}

async function requestContactPermission(): Promise<ContactPermission> {
  const current = await readContactPermission();
  if (current === 'granted') return current;
  if (Platform.OS === 'android') {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);
    if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
    return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
  }

  const result = await Contacts.requestPermissionsAsync();
  if (result.granted || result.status === 'granted') return 'granted';
  return result.canAskAgain ? 'denied' : 'blocked';
}

const ContactsContext = createContext<ContactsContextValue | null>(null);

function toInterpreterContact(contact: Contacts.ExistingContact, index: number): InterpreterContact {
  const localId = contact.id || `device-${index}-${contact.name || contact.phoneNumbers?.[0]?.number || contact.emails?.[0]?.email || 'contact'}`;
  return {
    id: localId,
    deviceContactId: contact.id ?? null,
    displayName: contact.name || [contact.firstName, contact.lastName].filter(Boolean).join(' ') || 'Unnamed contact',
    givenName: contact.firstName ?? null,
    familyName: contact.lastName ?? null,
    company: contact.company ?? null,
    phoneNumbers: (contact.phoneNumbers ?? []).map((phone) => ({ countryCode: phone.countryCode ?? undefined, label: phone.label || 'phone', value: phone.number || phone.digits || '' })).filter((phone) => phone.value),
    emailAddresses: (contact.emails ?? []).map((email) => ({ label: email.label || 'email', value: email.email || '' })).filter((email) => email.value),
  };
}

export function ContactsProvider({ children }: PropsWithChildren) {
  const [contacts, setContacts] = useState<InterpreterContact[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [permission, setPermission] = useState<ContactPermission>('checking');
  const revision = useRef(0);

  const loadDeviceContacts = useCallback(async (check: number) => {
    setLoading(true);
    setError('');
    try {
      const result = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.ID, Contacts.Fields.Name, Contacts.Fields.FirstName, Contacts.Fields.LastName, Contacts.Fields.Company, Contacts.Fields.PhoneNumbers, Contacts.Fields.Emails, Contacts.Fields.ImageAvailable],
        pageSize: 0,
        sort: Contacts.SortTypes.FirstName,
      });
      if (revision.current === check) setContacts(result.data.map(toInterpreterContact));
    } catch {
      if (revision.current === check) setError('Contacts could not be loaded. Please try again.');
    } finally {
      if (revision.current === check) setLoading(false);
    }
  }, []);

  const applyPermission = useCallback(async (next: ContactPermission, check: number) => {
    if (revision.current !== check) return;
    setPermission(next);
    if (next === 'granted') await loadDeviceContacts(check);
    else {
      setContacts([]);
      setLoading(false);
    }
  }, [loadDeviceContacts]);

  const refresh = useCallback(async () => {
    const check = ++revision.current;
    try {
      await applyPermission(await readContactPermission(), check);
    } catch {
      if (revision.current !== check) return;
      setError('Could not check contact access. Please try again.');
      await applyPermission('undetermined', check);
    }
  }, [applyPermission]);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      revision.current++;
      subscription.remove();
    };
  }, [refresh]);

  const value = useMemo<ContactsContextValue>(() => ({
    contacts,
    error,
    loading,
    permission,
    refresh,
    async requestAndImport() {
      const check = ++revision.current;
      const next = await requestContactPermission();
      if (revision.current !== check) {
        await refresh();
      } else {
        await applyPermission(next, check);
      }
      if (next === 'blocked') throw new Error('Open Settings to allow contact access, then try again.');
      if (next !== 'granted') throw new Error('Contact access was not allowed.');
    },
  }), [applyPermission, contacts, error, loading, permission, refresh]);

  return <ContactsContext.Provider value={value}>{children}</ContactsContext.Provider>;
}

export function useContacts() {
  const value = useContext(ContactsContext);
  if (!value) throw new Error('useContacts must be used inside ContactsProvider.');
  return value;
}

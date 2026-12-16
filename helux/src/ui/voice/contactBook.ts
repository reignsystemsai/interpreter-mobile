import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';

/**
 * Helux keeps contacts organized in four places: Favorites, Business, Personal and Customers.
 * - Phone contacts can be placed in a category (saved here, on the phone).
 * - People added in Helux ("+") are saved here with their category.
 * - Customers also include PREPHUB leads (pulled live, not saved here).
 * Phone contacts that were never placed show under Personal.
 */
export type Category = 'favorites' | 'business' | 'personal' | 'customers' | 'crm';
export const CATEGORIES: { key: Category; label: string }[] = [
  { key: 'favorites', label: 'Favorites' }, { key: 'business', label: 'Business' },
  { key: 'personal', label: 'Personal' }, { key: 'customers', label: 'Clients' },
  // Fed live from the CRM (PREPHUB). Its plus opens the CRM's own groups.
  { key: 'crm', label: 'CRM | PREPHUB' },
];
/** The CRM's groups, behind the plus on the CRM card. */
export type CrmGroup = 'top_priorities' | 'new' | 'engaged' | 'buyer_ready' | 'dpa_ready';
export const CRM_GROUPS: { key: CrmGroup; label: string }[] = [
  { key: 'top_priorities', label: 'Top priorities' }, { key: 'new', label: 'New' }, { key: 'engaged', label: 'Engaged' },
  { key: 'buyer_ready', label: 'Buyer ready' }, { key: 'dpa_ready', label: 'DPA ready' },
];
export type OwnContact = { id: string; name: string; phone: string; email?: string; category: Category };
export type Book = { tags: Record<string, Category>; own: OwnContact[]; labels?: Partial<Record<Category, string>> };

const file = () => new File(Paths.document, 'helux-contact-book.json');

export function loadBook(): Book {
  try {
    const f = file();
    if (!f.exists) return { tags: {}, own: [] };
    const data = JSON.parse(f.textSync()) as Partial<Book>;
    return { tags: data.tags ?? {}, own: Array.isArray(data.own) ? data.own : [], labels: data.labels ?? {} };
  } catch { return { tags: {}, own: [] }; }
}

export function saveBook(book: Book) {
  const f = file();
  if (!f.exists) f.create();
  f.write(JSON.stringify(book));
}

export function addOwn(book: Book, entry: Omit<OwnContact, 'id'>): Book {
  const next = { ...book, own: [...book.own, { ...entry, id: `helux-${randomUUID()}` }] };
  saveBook(next);
  return next;
}

/** Give a section your own name (e.g. "Business" → "Clients"). Empty name puts the original back. */
export function rename(book: Book, category: Category, name: string): Book {
  const labels = { ...book.labels, [category]: name.trim() || undefined };
  const next = { ...book, labels };
  saveBook(next);
  return next;
}

export function place(book: Book, contactId: string, category: Category): Book {
  const next: Book = contactId.startsWith('helux-')
    ? { ...book, own: book.own.map(c => c.id === contactId ? { ...c, category } : c) }
    : { ...book, tags: { ...book.tags, [contactId]: category } };
  saveBook(next);
  return next;
}

/** "business contacts" → 'business', "favorites" → 'favorites', … */
export function spokenCategory(words: string): Category | undefined {
  const w = words.toLowerCase();
  if (/favou?rite/.test(w)) return 'favorites';
  if (/business|work/.test(w)) return 'business';
  if (/personal|family|friends/.test(w)) return 'personal';
  if (/\bcrm\b|prep ?hub|lead/.test(w)) return 'crm';
  if (/customer|client/.test(w)) return 'customers';
  return undefined;
}

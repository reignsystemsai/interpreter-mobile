import { getSupabase } from '@reign/phone-engine/src/services/supabase';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';

/**
 * Uploads a photo, file or voice memo to the private "helux-media" bucket (the sender's own folder)
 * and returns a long-lived share link that goes into the text. Works for Helux and regular SMS.
 */
export async function uploadMedia(uri: string, contentType: string, ext: string) {
  const supabase = getSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in to Helux to send media.');
  const path = `${user.id}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${ext.replace(/^\./, '') || 'bin'}`;
  const bytes = await new File(uri).bytes();
  const { error } = await supabase.storage.from('helux-media').upload(path, bytes, { contentType, upsert: false });
  if (error) throw new Error('Could not upload. Try again.');
  const { data, error: linkError } = await supabase.storage.from('helux-media').createSignedUrl(path, 60 * 60 * 24 * 365);
  if (linkError || !data?.signedUrl) throw new Error('Could not create the share link.');
  return data.signedUrl;
}

export const MEMO = '🎤 Voice memo';
export const PHOTO = '📷 Photo';
export const FILE = '📎';

/** Reads a media line back out of a message body. */
export function mediaIn(text: string): { kind: 'memo' | 'photo' | 'file'; url: string; label: string } | null {
  const url = text.match(/https?:\/\/\S+helux-media\S+/)?.[0];
  if (!url) return null;
  if (text.startsWith(MEMO)) return { kind: 'memo', url, label: 'Voice memo' };
  if (text.startsWith(PHOTO)) return { kind: 'photo', url, label: 'Photo' };
  return { kind: 'file', url, label: text.replace(url, '').replace(FILE, '').trim() || 'File' };
}

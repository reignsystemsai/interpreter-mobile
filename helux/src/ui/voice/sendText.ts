import { phoneRpc } from '@reign/phone-engine/src/services/supabase';
import { type CallingProfile } from '@reign/phone-engine';
import { randomUUID } from 'expo-crypto';
import { sendPlainText } from '../workspace/helixCore';

/**
 * Sends a text spoken to Helux. If the person has a Helux number it goes as a private Helux text;
 * otherwise it goes as a regular SMS through helix-core (Twilio).
 */
export async function sendSpokenText(profile: CallingProfile, destination: string, body: string) {
  const peer = await phoneRpc('resolve_speak_device', { p_phone: destination });
  if (!peer.error && typeof peer.data === 'string' && peer.data !== profile.deviceId) {
    const sent = await phoneRpc('send_text', {
      p_device_id: profile.deviceId, p_peer_id: peer.data, p_message_id: randomUUID(), p_body: body,
    });
    if (sent.error) throw sent.error;
    return 'helux' as const;
  }
  await sendPlainText(destination, body);
  return 'sms' as const;
}

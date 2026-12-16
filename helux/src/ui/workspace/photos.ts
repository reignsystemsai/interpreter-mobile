import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { copyAsync } from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif',
};

export function loadPhotos(userId: string): Record<string, string> {
  const index = new File(directoryFor(userId), 'photos.json');
  try {
    if (!index.exists) return {};
    const saved: unknown = JSON.parse(index.textSync());
    if (!saved || typeof saved !== 'object') return {};
    return Object.fromEntries(Object.entries(saved).flatMap(([slot, name]) => {
      if (typeof name !== 'string' || !/^[\da-f-]+\.[a-z]+$/i.test(name)) return [];
      const photo = new File(directoryFor(userId), name);
      return photo.exists ? [[slot, photo.uri]] : [];
    }));
  } catch {
    return {};
  }
}

function directoryFor(userId: string) {
  return new Directory(Paths.document, 'helux-avatar-photos', userId);
}

export async function importPhoto(userId: string, slot: string) {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    if (!permission.canAskAgain) Alert.alert('Allow photos', 'Give Helux access to photos in Settings, then try again.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } },
    ]);
    else throw new Error('Photo library access is needed to pick a photo.');
    return;
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: .85,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return;
  const folder = directoryFor(userId);
  folder.create({ intermediates: true, idempotent: true });
  const photos = loadPhotos(userId);
  const previous = photos[slot];
  const name = randomUUID() + '.' + (extensions[asset.mimeType ?? '']
    ?? extensions['image/' + (asset.fileName?.split('.').pop()?.toLowerCase() ?? '')] ?? 'jpg');
  const destination = new File(folder, name);
  const index = new File(folder, 'photos.json');
  try {
    await copyAsync({ from: asset.uri, to: destination.uri });
    if (!destination.exists || !destination.size) throw new Error('The photo could not be imported.');
    // Persist names so photos survive a change to iOS's app-container path.
    const entries = Object.fromEntries(Object.entries({ ...photos, [slot]: destination.uri })
      .map(([key, uri]) => [key, uri.split('/').pop()]));
    if (!index.exists) index.create();
    index.write(JSON.stringify(entries));
  } catch (problem) {
    if (destination.exists) destination.delete();
    throw problem;
  }
  if (previous) {
    try { new File(previous).delete(); } catch { /* The new photo is already saved. */ }
  }
  return { ...photos, [slot]: destination.uri };
}

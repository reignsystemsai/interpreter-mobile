import { useState } from 'react';
import { FlatList, Image, Modal, Pressable, Text, View } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { copyAsync } from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, workspace } from './styles';

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif',
};
const imageName = /\.(?:jpe?g|png|webp|heic|heif|gif)$/i;

function savedPhotos(directory: Directory) {
  return directory.exists
    ? directory.list().filter((entry): entry is File => entry instanceof File && imageName.test(entry.name))
      .sort((a, b) => b.name.localeCompare(a.name))
    : [];
}

export function PhotosScreen({ userId }: { userId: string }) {
  const directory = new Directory(Paths.document, 'helux-photos', userId);
  const [photos, setPhotos] = useState(() => savedPhotos(directory));
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function savePhoto() {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      const result = await File.pickFileAsync(undefined, 'image/*');
      const picked = Array.isArray(result) ? result[0] : result;
      if (!picked) return;
      const photo = new File(picked.uri);
      const extension = extensions[photo.type] ?? photo.name.match(imageName)?.[0].slice(1).toLowerCase();
      if (!extension) {
        setNotice('Choose a JPEG, PNG, WebP, HEIC or GIF image.');
        return;
      }
      directory.create({ intermediates: true, idempotent: true });
      const destination = new File(directory, `${Date.now()}-${randomUUID()}.${extension}`);
      try {
        await copyAsync({ from: photo.uri, to: destination.uri });
        if (!destination.exists || destination.size === 0) throw new Error('Empty photo');
      } catch (problem) {
        if (destination.exists) destination.delete();
        throw problem;
      }
      setPhotos(savedPhotos(directory));
      setNotice('Photo saved.');
    } catch (problem) {
      if (!(problem instanceof Error) || !/cancel/i.test(problem.message)) setNotice('Could not save the photo. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <View style={workspace.content}>
    <Text accessibilityRole="header" style={workspace.heading}>Photos</Text>
    <Text style={workspace.muted}>Saved inside Helux on this phone.</Text>
    <Pressable accessibilityRole="button" disabled={busy} onPress={savePhoto} style={workspace.action}>
      <Text style={workspace.actionText}>{busy ? 'Saving…' : 'Add photo from Files'}</Text>
    </Pressable>
    {Boolean(notice) && <Text accessibilityRole="alert" style={workspace.muted}>{notice}</Text>}
    <FlatList data={photos} keyExtractor={photo => photo.uri} numColumns={2}
      contentContainerStyle={{ gap: 10, paddingBottom: 12 }} columnWrapperStyle={{ gap: 10 }}
      ListEmptyComponent={<Text style={workspace.muted}>Your saved photos will appear here.</Text>}
      renderItem={({ item, index }) => <Pressable accessibilityRole="button" accessibilityLabel={`Open saved photo ${index + 1}`}
        onPress={() => setSelected(item.uri)} style={{ width: '48%', aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.panel }}>
        <Image source={{ uri: item.uri }} style={{ width: '100%', height: '100%' }} />
      </Pressable>}
    />
    <Modal visible={selected !== null} animationType="fade" onRequestClose={() => setSelected(null)}>
      <SafeAreaView style={workspace.container}>
        {selected && <Image accessibilityLabel="Saved photo" source={{ uri: selected }} resizeMode="contain" style={{ flex: 1 }} />}
        <Pressable accessibilityRole="button" onPress={() => setSelected(null)} style={workspace.secondary}>
          <Text style={workspace.actionText}>Close</Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
  </View>;
}

import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { makePreview } from '@/capture/imageOps';
import { MAX_PHOTOS, slotCounts, type CapturePhoto } from '@/capture/session';
import { deleteFiles, importOriginal, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { PhotoStrip } from '@/components/PhotoStrip';
import { Segmented } from '@/components/Segmented';
import { newUuid } from '@/lib/ids';
import { SLOT_HINTS, SLOT_LABELS } from '@/lib/labels';
import { previewPath } from '@/lib/photoPaths';
import { PHOTO_SLOTS, type PhotoSlot } from '@/schemas/common';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Photograph one item: pick a slot, shoot (or pick from the library), repeat, then Next. */
export default function CaptureScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { session, sessionRef, committedRef, committed, dispatch, ensureFresh, discard } = useCaptureSession();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [focused, setFocused] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [slot, setSlot] = useState<PhotoSlot>('overall');

  useEffect(() => {
    ensureFresh();
  }, [ensureFresh]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  // Leaving with unsaved photos asks first, then deletes their files. After a save the photos
  // belong to the item (committed), so the guard is off. To let a blocked action through,
  // call repeat(): it lifts the guard first. Dispatching data.action directly would be
  // blocked again and loop.
  usePreventRemove(session.photos.length > 0 && !committed, ({ repeat }) => {
    if (committedRef.current) {
      repeat();
      return;
    }
    const n = sessionRef.current.photos.length;
    Alert.alert('Discard these photos?', `${n} photo${n === 1 ? '' : 's'} will be deleted.`, [
      { text: 'Keep going', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          discard();
          repeat();
        },
      },
    ]);
  });

  const remaining = MAX_PHOTOS - session.photos.length;
  const counts = slotCounts(session);

  /** Copies each source into permanent storage and builds its preview. All-or-nothing per photo. */
  const addSources = async (sourceUris: string[], forSlot: PhotoSlot) => {
    const draftId = session.draftId;
    const added: CapturePhoto[] = [];
    try {
      for (const [i, uri] of sourceUris.entries()) {
        setBusy(`Saving photo ${i + 1} of ${sourceUris.length}…`);
        const id = newUuid();
        const orig = await importOriginal(uri, draftId, id);
        const prev = previewPath(draftId, id);
        try {
          const size = await makePreview(orig, prev);
          added.push({
            id,
            slot: forSlot,
            originalPath: orig,
            previewPath: prev,
            previewWidth: size.width,
            previewHeight: size.height,
            rotation: 0,
            crop: null,
            processed: null,
          });
        } catch (e) {
          deleteFiles([orig, prev]);
          throw e;
        }
      }
    } catch (e) {
      Alert.alert('Could not add the photo', e instanceof Error ? e.message : String(e));
    } finally {
      if (added.length > 0) dispatch({ type: 'add', photos: added });
      setBusy(null);
    }
  };

  const takePhoto = async () => {
    if (!cameraRef.current || remaining <= 0) return;
    setBusy('Capturing…');
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 1, exif: false });
      await addSources([photo.uri], slot);
    } catch (e) {
      setBusy(null);
      Alert.alert('Could not take the photo', e instanceof Error ? e.message : String(e));
    }
  };

  const pickFromLibrary = async () => {
    if (remaining <= 0) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: remaining,
      quality: 1,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled) return;
    await addSources(result.assets.slice(0, remaining).map((a) => a.uri), slot);
  };

  const removePhoto = (id: string) => {
    const photo = session.photos.find((p) => p.id === id);
    if (!photo) return;
    dispatch({ type: 'remove', id });
    deleteFiles([photo.originalPath, photo.previewPath, ...(photo.processed ? [photo.processed.path] : [])]);
  };

  const cameraBlock = () => {
    if (!permission) return <ActivityIndicator color={colors.primary} />;
    if (!permission.granted) {
      return (
        <View style={styles.permission}>
          <Text style={styles.permissionText}>
            ItemVault needs the camera to photograph items. You can also add photos from your library.
          </Text>
          {permission.canAskAgain ? (
            <Button label="Allow camera" onPress={requestPermission} />
          ) : (
            <Button label="Open Settings" onPress={() => void Linking.openSettings()} />
          )}
        </View>
      );
    }
    return (
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        active={focused}
        animateShutter
        onCameraReady={() => setCameraReady(true)}
        onMountError={(e) => Alert.alert('Camera unavailable', e.message)}
      />
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.camera}>
        {cameraBlock()}
        <View style={styles.slotHint} pointerEvents="none">
          <Text style={styles.slotHintText}>{SLOT_HINTS[slot]}</Text>
        </View>
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color="#fff" />
            <Text style={styles.busyText}>{busy}</Text>
          </View>
        ) : null}
      </View>

      {session.photos.length > 0 ? (
        <PhotoStrip
          photos={session.photos.map((p) => ({ key: p.id, uri: uriOf(p.previewPath), slot: p.slot, rotation: p.rotation }))}
          onPress={(id) => router.push({ pathname: '/capture/photo/[id]', params: { id } })}
          onMove={(id, delta) => dispatch({ type: 'move', id, delta })}
          onRemove={removePhoto}
        />
      ) : null}

      <Segmented<PhotoSlot>
        options={PHOTO_SLOTS.map((s) => ({
          value: s,
          label: counts[s] > 0 ? `${SLOT_LABELS[s]} (${counts[s]})` : SLOT_LABELS[s],
        }))}
        value={slot}
        onChange={setSlot}
        accessibilityLabel="What the next photo shows"
        style={[styles.slots, { marginLeft: 12 + insets.left, marginRight: 12 + insets.right }]}
      />

      <View
        style={[
          styles.actions,
          {
            paddingBottom: BOTTOM_CLEARANCE + insets.bottom,
            paddingLeft: 12 + insets.left,
            paddingRight: 12 + insets.right,
          },
        ]}
      >
        <Button
          variant="secondary"
          label="Library"
          onPress={pickFromLibrary}
          disabled={!!busy || remaining <= 0}
          accessibilityLabel={`Add ${SLOT_LABELS[slot]} photos from library`}
          style={styles.flex1}
        />
        <Button
          label={remaining <= 0 ? 'Photo limit reached' : 'Take photo'}
          accessibilityLabel={`Take ${SLOT_LABELS[slot]} photo`}
          onPress={takePhoto}
          disabled={!!busy || !permission?.granted || !cameraReady || remaining <= 0}
          style={styles.flex2}
        />
        <Button
          variant="secondary"
          label={`Next (${session.photos.length})`}
          onPress={() => router.push('/capture/submit')}
          disabled={!!busy || session.photos.length === 0}
          accessibilityLabel={`Continue with ${session.photos.length} photos`}
          style={styles.flex1}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  camera: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  permission: { padding: 24, gap: 16, alignItems: 'center' },
  permissionText: { textAlign: 'center', fontSize: 16, color: '#fff' },
  slotHint: { position: 'absolute', top: 8, left: 8, right: 8, alignItems: 'center' },
  slotHintText: {
    color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
    textAlign: 'center',
  },
  busy: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  busyText: { color: '#fff', fontSize: 15 },
  slots: { marginTop: 8 },
  actions: { flexDirection: 'row', gap: 8, paddingTop: 10 },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
});

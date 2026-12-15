import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import {
  isFullRect,
  rotateClockwise,
  rotateCounterClockwise,
  rotateRectClockwise,
  rotateRectCounterClockwise,
  type NRect,
  type Rotation,
} from '@/capture/geometry';
import { uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { CropOverlay } from '@/components/CropOverlay';
import { Segmented } from '@/components/Segmented';
import { SLOT_LABELS } from '@/lib/labels';
import { PHOTO_SLOTS, type PhotoSlot } from '@/schemas/common';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Crop, rotate and re-label one photo. Changes apply only on "Done". */
export default function PhotoEditorScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, dispatch } = useCaptureSession();
  const index = session.photos.findIndex((p) => p.id === id);
  const photo = session.photos[index];

  const [rotation, setRotation] = useState<Rotation>(photo?.rotation ?? 0);
  const [crop, setCrop] = useState<NRect | null>(photo?.crop ?? null);
  const [slot, setSlot] = useState<PhotoSlot>(photo?.slot ?? 'overall');
  const onCropChange = useCallback((r: NRect) => setCrop(isFullRect(r) ? null : r), []);

  if (!photo) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.text }}>This photo no longer exists.</Text>
        <Button label="Back" onPress={() => router.back()} />
      </View>
    );
  }

  // The crop rect turns with the image so it keeps framing the same part of the photo.
  const turn = (dir: 'cw' | 'ccw') => {
    setRotation((r) => (dir === 'cw' ? rotateClockwise(r) : rotateCounterClockwise(r)));
    setCrop((c) => (c === null ? null : dir === 'cw' ? rotateRectClockwise(c) : rotateRectCounterClockwise(c)));
  };

  const done = () => {
    dispatch({ type: 'edit', id: photo.id, rotation, crop });
    if (slot !== photo.slot) dispatch({ type: 'setSlot', id: photo.id, slot });
    router.back();
  };

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingBottom: BOTTOM_CLEARANCE + insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <Text style={[styles.title, { color: colors.textMuted }]}>
        Photo {index + 1} of {session.photos.length}
      </Text>
      <View style={styles.editor}>
        <CropOverlay
          previewUri={uriOf(photo.previewPath)}
          previewWidth={photo.previewWidth}
          previewHeight={photo.previewHeight}
          rotation={rotation}
          crop={crop}
          onChange={onCropChange}
        />
      </View>
      <Segmented<PhotoSlot>
        options={PHOTO_SLOTS.map((s) => ({ value: s, label: SLOT_LABELS[s] }))}
        value={slot}
        onChange={setSlot}
        accessibilityLabel="What this photo shows"
        style={styles.slots}
      />
      <View style={styles.row}>
        <Button variant="secondary" label="⟲ Left" accessibilityLabel="Rotate left 90 degrees" onPress={() => turn('ccw')} style={styles.flex1} />
        <Button variant="secondary" label="Reset crop" onPress={() => setCrop(null)} disabled={crop === null} style={styles.flex1} />
        <Button variant="secondary" label="Right ⟳" accessibilityLabel="Rotate right 90 degrees" onPress={() => turn('cw')} style={styles.flex1} />
      </View>
      <View style={styles.row}>
        <Button variant="ghost" label="Cancel" onPress={() => router.back()} style={styles.flex1} />
        <Button label="Done" onPress={done} style={styles.flex2} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  title: { textAlign: 'center', paddingVertical: 6 },
  editor: { flex: 1 },
  slots: { marginHorizontal: 12, marginTop: 10 },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
});

import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { isFullRect } from '@/capture/geometry';
import { allProcessed, currentExtraction } from '@/capture/session';
import { deleteFiles, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { ItemVerifyEditor } from '@/components/verify/ItemVerifyEditor';
import { useDatabase } from '@/db/DatabaseProvider';
import { createItem, listRooms } from '@/db/itemsRepo';
import { getLastLocation, setLastLocation } from '@/db/settingsRepo';
import type { ItemInput, PhotoInput } from '@/schemas/item';
import { useTheme } from '@/theme/useTheme';
import { draftFromExtraction, emptyDraft, type ItemDraft } from '@/verify/draft';

type Seed = { state: 'loading' } | { state: 'ready'; draft: ItemDraft; rooms: string[] } | { state: 'error'; message: string };

/**
 * Verify a new item against its photos (seeded from the AI identification if there is one,
 * and from the sticky last-used location), then save it and show its label code.
 */
export default function NewItemReviewScreen() {
  const { colors } = useTheme();
  const db = useDatabase();
  const { manual } = useLocalSearchParams<{ manual?: string }>();
  const { session, commit } = useCaptureSession();
  const [seed, setSeed] = useState<Seed>({ state: 'loading' });
  const saved = useRef<{ entryCode: string } | null>(null);

  // Seeded once per screen visit: later session changes must not reset the user's edits.
  useEffect(() => {
    let cancelled = false;
    const extraction = manual === '1' ? null : currentExtraction(session);
    Promise.all([getLastLocation(db), listRooms(db)])
      .then(([location, rooms]) => {
        if (cancelled) return;
        const draft = extraction ? draftFromExtraction(extraction, location) : emptyDraft(location);
        setSeed({ state: 'ready', draft, rooms });
      })
      .catch((e: unknown) => {
        if (!cancelled) setSeed({ state: 'error', message: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!allProcessed(session)) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.text }}>The photos changed. Go back to prepare them again.</Text>
        <Button label="Back" onPress={() => router.back()} />
      </View>
    );
  }
  if (seed.state !== 'ready') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {seed.state === 'loading' ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Text style={{ color: colors.confidenceLow }} selectable>
            Could not load the form: {seed.message}
          </Text>
        )}
      </View>
    );
  }

  const photos = session.photos.map((p) => ({ key: p.id, uri: uriOf(p.processed!.path), slot: p.slot }));
  const photoInputs: PhotoInput[] = session.photos.map((p) => ({
    slot: p.slot,
    originalPath: p.originalPath,
    processedPath: p.processed!.path,
    width: p.processed!.width,
    height: p.processed!.height,
    rotation: p.rotation,
    crop: isFullRect(p.crop) ? null : p.crop,
  }));

  const onSave = async (input: ItemInput) => {
    // Every attempt for this capture, failed ones included, is linked to the saved item.
    const item = await createItem(db, input, { extractionRunIds: session.runIds });
    commit();
    // Editing previews are not part of the saved item.
    deleteFiles(session.photos.map((p) => p.previewPath));
    saved.current = { entryCode: item.entryCode };
    if (item.locationRoom !== null) {
      // Sticky location for the next item. The item is already saved, so a failure here only warns.
      setLastLocation(db, { room: item.locationRoom, spot: item.locationSpot }).catch((e: unknown) =>
        console.warn('Could not remember the location', e),
      );
    }
  };

  const onSaved = () => {
    const code = saved.current?.entryCode ?? '';
    Alert.alert(`Saved as ${code}`, `Write ${code} on the item’s label.`, [
      {
        text: 'Done',
        style: 'cancel',
        onPress: () => router.dismissAll(),
      },
      {
        text: 'Scan next item',
        onPress: () => {
          router.dismissAll();
          router.push('/capture');
        },
      },
    ]);
  };

  return (
    <ItemVerifyEditor
      initialDraft={seed.draft}
      photos={photos}
      photoInputs={photoInputs}
      rooms={seed.rooms}
      entryCode={null}
      saveLabel="Save item"
      onSave={onSave}
      onSaved={onSaved}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
});

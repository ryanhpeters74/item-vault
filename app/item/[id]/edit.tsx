import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { uriOf } from '@/capture/storage';
import { ItemStateView } from '@/components/StateView';
import { ItemVerifyEditor } from '@/components/verify/ItemVerifyEditor';
import { useDatabase } from '@/db/DatabaseProvider';
import { listRooms, updateItem } from '@/db/itemsRepo';
import type { Item } from '@/db/types';
import { useItem } from '@/db/useItem';
import type { ItemInput, PhotoInput } from '@/schemas/item';
import { draftFromItem } from '@/verify/draft';

/** Verify and edit a saved item against its photos. The entry code never changes. */
export default function EditItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useItem(id);
  if (state.status !== 'ready') return <ItemStateView state={state} />;
  // Keyed by id + updatedAt: a reload with newer data starts a fresh draft.
  return <Editor key={`${state.item.id}:${state.item.updatedAt}`} item={state.item} />;
}

function Editor({ item }: { item: Item }) {
  const db = useDatabase();
  const [rooms, setRooms] = useState<string[]>([]);
  const initialDraft = useMemo(() => draftFromItem(item), [item]);

  useFocusEffect(
    useCallback(() => {
      listRooms(db)
        .then(setRooms)
        .catch((e: unknown) => console.warn('Could not load room suggestions', e));
    }, [db]),
  );

  const photos = item.photos.map((p) => ({ key: String(p.id), uri: uriOf(p.processedPath), slot: p.slot }));
  const photoInputs: PhotoInput[] = item.photos.map(({ id: _id, ...p }) => p);

  return (
    <>
      <Stack.Screen options={{ title: `Edit ${item.entryCode}` }} />
      <ItemVerifyEditor
        initialDraft={initialDraft}
        photos={photos}
        photoInputs={photoInputs}
        rooms={rooms}
        entryCode={item.entryCode}
        saveLabel="Save changes"
        onSave={async (input: ItemInput) => {
          await updateItem(db, item.id, input);
        }}
        onSaved={() => router.back()}
      />
    </>
  );
}

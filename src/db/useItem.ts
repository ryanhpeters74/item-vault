import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useDatabase } from './DatabaseProvider';
import { getItem } from './itemsRepo';
import type { Item } from './types';

export type ItemState =
  | { status: 'loading' }
  | { status: 'ready'; item: Item }
  | { status: 'missing' }
  | { status: 'error'; message: string };

/** Loads an item by route id and reloads whenever the screen regains focus. */
export function useItem(idParam: string | string[] | undefined): ItemState {
  const db = useDatabase();
  const [state, setState] = useState<ItemState>({ status: 'loading' });
  const id = typeof idParam === 'string' && /^\d+$/.test(idParam) ? Number(idParam) : null;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (id === null) {
        setState({ status: 'missing' });
        return;
      }
      getItem(db, id)
        .then((item) => {
          if (active) setState(item ? { status: 'ready', item } : { status: 'missing' });
        })
        .catch((e: unknown) => {
          if (active) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
        });
      return () => {
        active = false;
      };
    }, [db, id]),
  );

  return state;
}

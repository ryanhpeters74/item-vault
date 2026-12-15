import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { Chips } from '@/components/Chips';
import { useDatabase } from '@/db/DatabaseProvider';
import { listAssignees, listItems, listRooms } from '@/db/itemsRepo';
import { buildFtsQuery, searchItems } from '@/db/search';
import type { ItemFilters, ItemSummary } from '@/db/types';
import { viewToParams } from '@/export/view';
import { formatUsd, formatUsdRange } from '@/lib/money';
import { valueTotals } from '@/lib/totals';
import { CATEGORIES, DISPOSITIONS } from '@/schemas/common';
import { useTheme } from '@/theme/useTheme';

const SEARCH_DEBOUNCE_MS = 200;

/** Catalog: every item, full-text search (FTS5), room/category/disposition/needs-review filters, value totals. */
export default function CatalogScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
  // The tab bar clears the bottom; in landscape the navigation bar can sit at either side.
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filters, setFilters] = useState<ItemFilters>({});
  const [showFilters, setShowFilters] = useState(false);
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text]);

  const searching = buildFtsQuery(debounced) !== null;

  const load = useCallback(() => {
    const mine = ++seq.current;
    const q = buildFtsQuery(debounced) !== null ? searchItems(db, debounced, filters) : listItems(db, filters);
    Promise.all([q, listRooms(db), listAssignees(db)])
      .then(([r, roomList, people]) => {
        if (mine !== seq.current) return; // a newer query superseded this one
        setItems(r);
        setRooms(roomList);
        setAssignees(people);
        setLoaded(true);
        setError(null);
      })
      .catch((e: unknown) => {
        if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
      });
  }, [db, debounced, filters]);

  // Re-query on focus (items may have changed) and whenever the query or filters change.
  useFocusEffect(load);

  const setFilter = <K extends keyof ItemFilters>(key: K, value: ItemFilters[K] | undefined) =>
    setFilters((f) => {
      const next = { ...f };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });

  const active = Object.keys(filters).length;
  const totals = valueTotals(items);
  const filtered = searching || active > 0;

  const empty = !loaded
    ? null
    : filtered
      ? 'No items match.'
      : 'Nothing cataloged yet. Tap “Scan an item” to photograph your first piece.';

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={styles.header}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Search names, marks, serials, rooms, stories"
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search the catalog"
          style={[styles.search, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]}
        />
        <View style={styles.filterRow}>
          <Button
            compact
            variant="secondary"
            label={`${showFilters ? '▴' : '▾'} Filters${active > 0 ? ` (${active})` : ''}`}
            accessibilityLabel={`${showFilters ? 'Hide' : 'Show'} filters, ${active} active`}
            onPress={() => setShowFilters((s) => !s)}
          />
          <Chips
            options={['Needs review'] as const}
            value={filters.needsReview ? 'Needs review' : null}
            onChange={() => setFilter('needsReview', true)}
            onClear={() => setFilter('needsReview', undefined)}
            accessibilityLabel="Only items that need review"
          />
          {active > 0 ? <Button compact variant="ghost" label="Clear" onPress={() => setFilters({})} /> : null}
          <View style={styles.spacer} />
          <Button
            compact
            variant="secondary"
            label="Export…"
            accessibilityLabel={filtered ? 'Export these items or the whole catalog' : 'Export the catalog'}
            onPress={() => router.push({ pathname: '/export', params: viewToParams({ query: debounced, filters }) })}
          />
        </View>
        {showFilters ? (
          <View style={[styles.panel, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <FilterGroup title="Room">
              {rooms.length === 0 ? (
                <Text style={{ color: colors.textMuted }}>No rooms yet.</Text>
              ) : (
                <Chips
                  options={rooms}
                  value={rooms.find((r) => r.toLowerCase() === filters.room?.toLowerCase()) ?? null}
                  onChange={(v) => setFilter('room', v)}
                  onClear={() => setFilter('room', undefined)}
                  accessibilityLabel="Filter by room"
                />
              )}
            </FilterGroup>
            <FilterGroup title="Category">
              <Chips
                options={CATEGORIES}
                value={filters.category ?? null}
                onChange={(v) => setFilter('category', v)}
                onClear={() => setFilter('category', undefined)}
                accessibilityLabel="Filter by category"
              />
            </FilterGroup>
            {assignees.length > 0 ? (
              <FilterGroup title="Assigned to">
                <Chips
                  options={assignees}
                  value={assignees.find((a) => a.toLowerCase() === filters.assignedTo?.toLowerCase()) ?? null}
                  onChange={(v) => setFilter('assignedTo', v)}
                  onClear={() => setFilter('assignedTo', undefined)}
                  accessibilityLabel="Filter by person"
                />
              </FilterGroup>
            ) : null}
            <FilterGroup title="Disposition">
              <Chips
                options={DISPOSITIONS}
                value={filters.disposition ?? null}
                onChange={(v) => setFilter('disposition', v)}
                onClear={() => setFilter('disposition', undefined)}
                accessibilityLabel="Filter by disposition"
              />
            </FilterGroup>
          </View>
        ) : null}
        {loaded && items.length > 0 ? (
          <Text style={{ color: colors.textMuted }} accessibilityRole="summary">
            {totals.count} item{totals.count === 1 ? '' : 's'}
            {totals.lowCents + totals.highCents > 0 ? ` · est. ${formatUsdRange(totals.lowCents, totals.highCents)}` : ''}
            {totals.unvaluedCount > 0 ? ` · ${totals.unvaluedCount} unvalued` : ''}
          </Text>
        ) : null}
      </View>
      {error ? <Text style={[styles.error, { color: colors.confidenceLow }]}>{error}</Text> : null}
      <FlatList
        data={items}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={empty ? <Text style={[styles.empty, { color: colors.textMuted }]}>{empty}</Text> : undefined}
        renderItem={({ item }) => <Row item={item} />}
      />
      {/* Inside the tabs: the tab bar already sits above Android's navigation bar. */}
      <Button label="＋ Scan an item" onPress={() => router.push('/capture')} style={styles.fab} />
    </View>
  );
}

function Row({ item }: { item: ItemSummary }) {
  const { colors } = useTheme();
  const value =
    item.confirmedValueCents !== null
      ? formatUsd(item.confirmedValueCents)
      : item.aiValueLowCents !== null && item.aiValueHighCents !== null
        ? `est. ${formatUsdRange(item.aiValueLowCents, item.aiValueHighCents)}`
        : null;
  const where = [item.locationRoom, item.locationSpot].filter(Boolean).join(' — ');
  const fate = item.disposition === 'Assigned' && item.assignedTo ? `Assigned to ${item.assignedTo}` : item.disposition;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(item.id) } })}
      accessibilityRole="button"
      accessibilityLabel={`${item.entryCode}, ${item.title}${item.needsReview ? ', needs review' : ''}`}
      style={({ pressed }) => [styles.row, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
    >
      {item.thumbnailPath ? (
        <Image source={{ uri: uriOf(item.thumbnailPath) }} style={styles.thumb} resizeMode="cover" />
      ) : (
        <View style={[styles.thumb, styles.noThumb, { backgroundColor: colors.border }]} />
      )}
      <View style={styles.rowText}>
        <Text style={[styles.code, { color: colors.accent }]}>{item.entryCode}</Text>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={{ color: colors.textMuted }} numberOfLines={1}>
          {[item.category, where].filter(Boolean).join(' · ')}
        </Text>
        <Text style={{ color: colors.textMuted }} numberOfLines={1}>
          {[value, fate].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {item.needsReview ? (
        <Text style={[styles.badge, { color: colors.confidenceMedium, borderColor: colors.confidenceMedium }]}>
          {item.openSpans > 0 ? `Review (${item.openSpans})` : 'Review'}
        </Text>
      ) : null}
    </Pressable>
  );
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.group}>
      <Text style={{ color: colors.textMuted, fontWeight: '600', fontSize: 13 }}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  search: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  panel: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, gap: 12 },
  group: { gap: 6 },
  spacer: { flex: 1 },
  error: { paddingHorizontal: 16, paddingTop: 8 },
  list: { padding: 16, paddingBottom: 96 },
  empty: { textAlign: 'center', marginTop: 48, fontSize: 16 },
  row: {
    padding: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: '#000' },
  noThumb: { opacity: 0.4 },
  rowText: { flex: 1, gap: 1 },
  code: { fontSize: 13, fontWeight: '800' },
  title: { fontSize: 16, fontWeight: '600' },
  badge: { fontSize: 12, fontWeight: '700', borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  fab: { position: 'absolute', left: 16, right: 16, bottom: 16 },
});

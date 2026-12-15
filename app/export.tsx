import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { Segmented } from '@/components/Segmented';
import { useDatabase } from '@/db/DatabaseProvider';
import { listItems } from '@/db/itemsRepo';
import { searchItems } from '@/db/search';
import { createExport, shareExport, type ExportFormat } from '@/export/exportService';
import { describeView, isWholeCatalog, viewFromParams } from '@/export/view';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

const FORMATS: { value: ExportFormat; label: string; help: string }[] = [
  {
    value: 'pdf',
    label: 'PDF',
    help: 'A printable catalog grouped by room, with a photo of each item, maker’s marks and value totals.',
  },
  {
    value: 'csv',
    label: 'CSV',
    help: 'One row per item for Excel or Google Sheets. Values are in dollars.',
  },
  {
    value: 'json',
    label: 'JSON',
    help: 'A complete backup of the whole catalog (always every item), including AI doubts and photo edits. Photo files are not included.',
  },
];

type Scope = 'view' | 'all';
type Status = { state: 'idle' } | { state: 'working' } | { state: 'done'; text: string } | { state: 'error'; text: string };

/** Export the Catalog tab's current view (params) or the whole catalog, then open the share sheet. */
export default function ExportScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const view = useMemo(() => viewFromParams(params), [params]);
  const filtered = !isWholeCatalog(view);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [scope, setScope] = useState<Scope>(filtered ? 'view' : 'all');
  const [counts, setCounts] = useState<{ view: number; all: number } | null>(null);
  const [status, setStatus] = useState<Status>({ state: 'idle' });

  useEffect(() => {
    let active = true;
    Promise.all([view.query !== '' ? searchItems(db, view.query, view.filters) : listItems(db, view.filters), listItems(db)])
      .then(([v, a]) => {
        if (active) setCounts({ view: v.length, all: a.length });
      })
      .catch((e: unknown) => {
        if (active) setStatus({ state: 'error', text: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      active = false;
    };
  }, [db, view]);

  const effectiveScope: Scope = format === 'json' || !filtered ? 'all' : scope;
  const working = status.state === 'working';

  const run = async () => {
    setStatus({ state: 'working' });
    try {
      const file = await createExport(db, { format, view: effectiveScope === 'view' ? view : null });
      await shareExport(file, effectiveScope === 'view' ? 'Share selected items' : 'Share catalog');
      const label = FORMATS.find((f) => f.value === format)!.label;
      const missing = file.missingPhotos > 0 ? ` ${file.missingPhotos} photo${file.missingPhotos === 1 ? '' : 's'} could not be read.` : '';
      setStatus({ state: 'done', text: `Exported ${file.itemCount} item${file.itemCount === 1 ? '' : 's'} as ${label}.${missing}` });
    } catch (e) {
      setStatus({ state: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const n = (k: Scope) => (counts ? ` (${counts[k]})` : '');

  return (
    <View style={[styles.flex, { backgroundColor: colors.background, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.label, { color: colors.text }]}>Format</Text>
        <Segmented<ExportFormat>
          accessibilityLabel="Export format"
          options={FORMATS.map(({ value, label }) => ({ value, label }))}
          value={format}
          onChange={setFormat}
          disabled={working}
        />
        <Text style={{ color: colors.textMuted }}>{FORMATS.find((f) => f.value === format)!.help}</Text>

        <Text style={[styles.label, { color: colors.text }]}>Items</Text>
        {filtered && format !== 'json' ? (
          <>
            <Segmented<Scope>
              accessibilityLabel="Which items"
              options={[
                { value: 'view', label: `This view${n('view')}` },
                { value: 'all', label: `Whole catalog${n('all')}` },
              ]}
              value={scope}
              onChange={setScope}
              disabled={working}
            />
            {scope === 'view' ? <Text style={{ color: colors.textMuted }}>{describeView(view)}</Text> : null}
          </>
        ) : (
          <Text style={{ color: colors.textMuted }}>
            Whole catalog{n('all')}.
            {filtered ? ' JSON backups always contain every item.' : ' To export part of it, filter the Catalog first.'}
          </Text>
        )}

        {status.state === 'done' ? <Text style={{ color: colors.accent }}>{status.text}</Text> : null}
        {status.state === 'error' ? (
          <View style={[styles.error, { backgroundColor: colors.confidenceLowBg }]} accessibilityRole="alert">
            <Text style={{ color: colors.confidenceLow, fontWeight: '700' }}>Export failed</Text>
            <Text style={{ color: colors.text }} selectable>
              {status.text}
            </Text>
          </View>
        ) : null}

        <Text style={[styles.note, { color: colors.textMuted }]}>Exports never include your Anthropic API key.</Text>
      </ScrollView>
      <View
        style={[
          styles.bar,
          { paddingBottom: BOTTOM_CLEARANCE + insets.bottom, borderTopColor: colors.border, backgroundColor: colors.surface },
        ]}
      >
        {working ? (
          <View style={styles.row}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.textMuted }}>Preparing the file…</Text>
          </View>
        ) : (
          <Button label="Export and share" onPress={() => void run()} disabled={counts === null} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 12 },
  label: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 48 },
  error: { borderRadius: 12, padding: 12, gap: 6 },
  note: { fontSize: 13, marginTop: 8 },
  bar: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});

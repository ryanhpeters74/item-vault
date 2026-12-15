import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deletePhotoFiles, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { ItemStateView } from '@/components/StateView';
import { useDatabase } from '@/db/DatabaseProvider';
import { deleteItem } from '@/db/itemsRepo';
import type { Item } from '@/db/types';
import { useItem } from '@/db/useItem';
import { SLOT_LABELS } from '@/lib/labels';
import { ebaySoldSearchUrl } from '@/lib/links';
import { formatUsd, formatUsdRange } from '@/lib/money';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Read-only view of one item, with sold-listing searches, edit and delete. */
export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useItem(id);
  if (state.status !== 'ready') return <ItemStateView state={state} />;
  return <ItemDetail item={state.item} />;
}

function ItemDetail({ item }: { item: Item }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const db = useDatabase();
  const openSpans = item.uncertainSpans.filter((s) => !s.resolved);
  const needsReview = item.status === 'needs_review' || openSpans.length > 0;
  const edit = () => router.push({ pathname: '/item/[id]/edit', params: { id: String(item.id) } });

  const confirmDelete = () =>
    Alert.alert(
      `Delete ${item.entryCode}?`,
      `“${item.title}” and its photos will be permanently deleted. The code ${item.entryCode} will not be reused.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const photos = await deleteItem(db, item.id);
              try {
                deletePhotoFiles(photos.flatMap((p) => [p.originalPath, p.processedPath]));
              } catch (e) {
                console.warn('Item deleted but some photo files remain', e);
              }
              router.back();
            } catch (e) {
              Alert.alert('Could not delete', e instanceof Error ? e.message : String(e));
            }
          },
        },
      ],
    );

  const openSearch = (term: string) =>
    Linking.openURL(ebaySoldSearchUrl(term)).catch((e: unknown) =>
      Alert.alert('Could not open the browser', e instanceof Error ? e.message : String(e)),
    );

  const where = [item.locationRoom, item.locationSpot].filter(Boolean).join(' — ');
  const fate = item.disposition === 'Assigned' ? `Assigned to ${item.assignedTo ?? ''}` : item.disposition;

  return (
    <View style={[styles.flex, { backgroundColor: colors.background, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Stack.Screen options={{ title: item.entryCode }} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.code, { color: colors.accent }]} selectable>
          {item.entryCode}
        </Text>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {item.title}
        </Text>
        <Text style={{ color: colors.textMuted }}>{[item.category, where].filter(Boolean).join(' · ')}</Text>

        {needsReview ? (
          <View style={[styles.banner, { backgroundColor: colors.confidenceMediumBg }]}>
            <Text style={{ color: colors.text, fontWeight: '600' }}>
              {openSpans.length > 0
                ? `${openSpans.length} detail${openSpans.length === 1 ? '' : 's'} still need checking against the photos.`
                : 'Marked as needing review.'}
            </Text>
            {openSpans.map((s) => (
              <Text key={s.id} style={{ color: colors.text }}>
                • {s.field}: {s.rawGuess ? `“${s.rawGuess}” — ` : ''}
                {s.reason}
              </Text>
            ))}
          </View>
        ) : null}

        {item.photos.length > 0 ? (
          <ScrollView horizontal contentContainerStyle={styles.photos} showsHorizontalScrollIndicator={false}>
            {item.photos.map((p, i) => (
              <Pressable
                key={p.id}
                onPress={edit}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Photo ${i + 1}, ${SLOT_LABELS[p.slot]}. Opens the verification view.`}
              >
                <Image source={{ uri: uriOf(p.processedPath) }} style={[styles.photo, { borderColor: colors.border }]} resizeMode="cover" />
                <Text style={[styles.slot, { color: colors.textMuted }]}>{SLOT_LABELS[p.slot]}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        <Section title="Value">
          <Row label="AI estimate">
            {item.aiValueLowCents !== null && item.aiValueHighCents !== null
              ? `${formatUsdRange(item.aiValueLowCents, item.aiValueHighCents)}${item.aiConfidence ? ` (${item.aiConfidence} confidence)` : ''}`
              : null}
          </Row>
          <Row label="Confirmed">
            {item.confirmedValueCents !== null
              ? `${formatUsd(item.confirmedValueCents)}${item.valuationDate ? ` on ${item.valuationDate}` : ''}`
              : null}
          </Row>
          {item.aiSearchTerms.length > 0 ? (
            <View style={styles.searches}>
              <Text style={{ color: colors.textMuted }}>Check sold listings on eBay:</Text>
              {item.aiSearchTerms.map((t) => (
                <Pressable key={t} onPress={() => void openSearch(t)} accessibilityRole="link" hitSlop={4}>
                  <Text style={[styles.link, { color: colors.accent }]}>🔎 {t}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Section>

        <Section title="Disposition">
          <Text style={[styles.body, { color: colors.text }]}>{fate}</Text>
        </Section>

        <Section title="Details">
          <Row label="Description">{item.description}</Row>
          <Row label="Maker’s marks">{item.makerMarks}</Row>
          <Row label="Materials">{item.materials}</Row>
          <Row label="Era / style">{item.eraOrStyle}</Row>
          <Row label="Condition">{item.conditionNotes}</Row>
        </Section>

        <Section title="Provenance">
          <Text style={[styles.body, { color: item.provenance ? colors.text : colors.textMuted }]} selectable>
            {item.provenance ?? 'No story recorded yet.'}
          </Text>
        </Section>

        <Button variant="danger" label="Delete item" onPress={confirmDelete} style={styles.delete} />
      </ScrollView>
      <View
        style={[
          styles.bar,
          { paddingBottom: BOTTOM_CLEARANCE + insets.bottom, borderTopColor: colors.border, backgroundColor: colors.surface },
        ]}
      >
        <Button label={needsReview ? 'Verify against photos' : 'Edit'} onPress={edit} />
      </View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** A labelled value; omitted when empty. */
function Row({ label, children }: { label: string; children: string | null }) {
  const { colors } = useTheme();
  if (children === null || children === '') return null;
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.body, { color: colors.text }]} selectable>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 10, paddingBottom: 24 },
  code: { fontSize: 15, fontWeight: '800' },
  title: { fontSize: 24, fontWeight: '700' },
  banner: { borderRadius: 10, padding: 10, gap: 4 },
  photos: { gap: 10, paddingVertical: 4 },
  photo: { width: 120, height: 120, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, backgroundColor: '#000' },
  slot: { fontSize: 12, marginTop: 2, textAlign: 'center' },
  section: { gap: 6, marginTop: 8 },
  sectionTitle: { fontSize: 18, fontWeight: '700' },
  row: { gap: 1 },
  label: { fontSize: 13, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 23 },
  searches: { gap: 6, marginTop: 4 },
  link: { fontSize: 16, textDecorationLine: 'underline' },
  delete: { marginTop: 24 },
  bar: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});

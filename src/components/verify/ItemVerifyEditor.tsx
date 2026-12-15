import { usePreventRemove } from 'expo-router';
import { useMemo, useReducer, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { Chips } from '@/components/Chips';
import { PhotoStrip, type StripPhoto } from '@/components/PhotoStrip';
import { ZoomableImage } from '@/components/ZoomableImage';
import { SLOT_LABELS } from '@/lib/labels';
import { CATEGORIES, DISPOSITIONS } from '@/schemas/common';
import type { ItemInput, PhotoInput } from '@/schemas/item';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';
import {
  draftReducer,
  openSpanCount,
  openSpansFor,
  todayIso,
  toItemInput,
  type DraftErrors,
  type DraftField,
  type ItemDraft,
  type TextField,
} from '@/verify/draft';
import { ConfidenceField } from './ConfidenceField';
import { Field } from './Field';
import { UncertainSpansPanel } from './UncertainSpansPanel';

type Mode = 'split' | 'photos' | 'fields';

interface Props {
  initialDraft: ItemDraft;
  /** Shown next to the fields. */
  photos: readonly StripPhoto[];
  /** Saved with the item, in the same order. */
  photoInputs: PhotoInput[];
  /** Rooms already in use, offered as suggestions. */
  rooms: readonly string[];
  /** e.g. "P-007" when editing a saved item; null for a new one. */
  entryCode: string | null;
  saveLabel: string;
  /** Persist the validated input. Throw to report failure; the draft is kept. */
  onSave: (input: ItemInput) => Promise<void>;
  /** Called after a successful save, once the unsaved-changes guard is off. */
  onSaved: () => void;
}

/**
 * The verification screen: the photos (pinch-zoomable) and the editable fields, side by
 * side, stacked, or as tabs. Anything the model could not confirm is highlighted until the
 * user resolves it. Save sits in a bar above the system navigation bar.
 */
export function ItemVerifyEditor({ initialDraft, photos, photoInputs, rooms, entryCode, saveLabel, onSave, onSaved }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;

  const [draft, dispatch] = useReducer(draftReducer, initialDraft);
  const [mode, setMode] = useState<Mode>('split');
  const [photoIndex, setPhotoIndex] = useState(0);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const photo = photos[Math.min(photoIndex, photos.length - 1)];
  const open = openSpanCount(draft);

  // Unsaved-changes guard, off once saved (or discarded). A blocked action is let through
  // with repeat(), which lifts the guard first: dispatching data.action directly is blocked
  // again and loops, freezing the app (the RecipeVault Android save hang).
  const [left, setLeft] = useState(false);
  const [initialJson] = useState(() => JSON.stringify(initialDraft));
  const dirty = useMemo(() => JSON.stringify(draft) !== initialJson, [draft, initialJson]);
  const disableLeaveGuard = usePreventRemove(dirty && !left, ({ repeat }) => {
    Alert.alert('Discard changes?', 'Your edits to this item have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setLeft(true);
          repeat();
        },
      },
    ]);
  });

  const save = async () => {
    const result = toItemInput(draft, photoInputs);
    if (!result.ok) {
      setErrors(result.errors);
      setMode((m) => (m === 'photos' ? 'fields' : m));
      const n = Object.keys(result.errors).length;
      Alert.alert('Check the highlighted fields', `${n} field${n === 1 ? ' needs' : 's need'} fixing before saving.`);
      return;
    }
    setErrors({});
    setSaveError(null);
    setSaving(true);
    let saved = false;
    try {
      await onSave(result.input);
      saved = true;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setSaveError(message);
      Alert.alert('Could not save', message);
    } finally {
      setSaving(false);
    }
    if (saved) {
      setLeft(true);
      disableLeaveGuard();
      try {
        onSaved();
      } catch (e) {
        Alert.alert('Saved, but could not continue', e instanceof Error ? e.message : String(e));
      }
    }
  };

  const set = (field: TextField) => (value: string) => dispatch({ type: 'set', field, value });

  const field = (
    name: TextField,
    label: string,
    opts: Partial<Pick<Parameters<typeof Field>[0], 'placeholder' | 'multiline' | 'keyboardType' | 'autoCorrect' | 'autoCapitalize'>> = {},
  ) => (
    <Flagged field={name} draft={draft} errors={errors}>
      <Field label={label} value={draft[name]} onChangeText={set(name)} {...opts} />
    </Flagged>
  );

  const roomQuery = draft.locationRoom.trim().toLowerCase();
  const roomSuggestions = rooms
    .filter((r) => r.toLowerCase() !== roomQuery && r.toLowerCase().includes(roomQuery))
    .slice(0, 8);

  const photosPane = photo ? (
    <View style={styles.flex1}>
      <ZoomableImage key={photo.uri} uri={photo.uri} accessibilityLabel={`${SLOT_LABELS[photo.slot]} photo, ${photoIndex + 1} of ${photos.length}`} />
      {photos.length > 1 ? (
        <View style={{ backgroundColor: colors.background }}>
          <PhotoStrip photos={photos} selectedKey={photo.key} onPress={(_k, i) => setPhotoIndex(i)} />
        </View>
      ) : null}
    </View>
  ) : (
    <View style={[styles.flex1, styles.center]}>
      <Text style={{ color: colors.textMuted }}>No photos for this item.</Text>
    </View>
  );

  const bannerFlagged = open > 0 || draft.aiConfidence === 'low' || draft.aiConfidence === 'medium';
  const fieldsPane = (
    <ScrollView
      style={styles.flex1}
      contentContainerStyle={styles.fieldsContent}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <View
        style={[styles.banner, { backgroundColor: bannerFlagged ? colors.confidenceMediumBg : colors.surface, borderColor: colors.border }]}
        accessibilityRole="summary"
      >
        {entryCode ? <Text style={[styles.code, { color: colors.text }]}>{entryCode}</Text> : null}
        <Text style={{ color: colors.text, fontWeight: '600' }}>
          {draft.aiConfidence === null ? 'Entered by hand' : `AI confidence: ${draft.aiConfidence}`}
          {draft.spans.length > 0 ? ` · ${open === 0 ? '✓ all doubts resolved' : `${open} thing${open === 1 ? '' : 's'} to check`}` : ''}
        </Text>
      </View>
      {errors.form ? <Text style={{ color: colors.confidenceLow }}>{errors.form}</Text> : null}

      {field('title', 'Title', { placeholder: 'Oak rocking chair' })}
      <Flagged field="category" draft={draft} errors={errors}>
        <Label text="Category" />
        <Chips options={CATEGORIES} value={draft.category} onChange={(v) => dispatch({ type: 'setCategory', value: v })} accessibilityLabel="Category" />
      </Flagged>

      <Section title="Location">
        {field('locationRoom', 'Room', { placeholder: 'Dining Room', autoCapitalize: 'words' })}
        {roomSuggestions.length > 0 ? (
          <Chips
            options={roomSuggestions}
            value={null}
            onChange={(room) => dispatch({ type: 'set', field: 'locationRoom', value: room })}
            accessibilityLabel="Rooms already used"
          />
        ) : null}
        {field('locationSpot', 'Spot', { placeholder: 'China cabinet, top shelf' })}
      </Section>

      <Section title="Description">
        {field('description', 'Description', { multiline: true, autoCorrect: true })}
        {field('makerMarks', 'Maker’s marks, hallmarks, serial numbers', { multiline: true, placeholder: 'As written on the item' })}
        {field('materials', 'Materials', { placeholder: 'Sterling silver' })}
        {field('eraOrStyle', 'Era / style', { placeholder: 'Art Deco, c. 1930' })}
        {field('conditionNotes', 'Condition', { multiline: true, autoCorrect: true })}
      </Section>

      <Section title="Value">
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>
          The AI range is a rough triage estimate from photos, not an appraisal. Check sold listings before relying on it.
        </Text>
        <View style={styles.line}>
          <View style={styles.flex1}>{field('aiValueLow', 'AI low ($)', { keyboardType: 'decimal-pad' })}</View>
          <View style={styles.flex1}>{field('aiValueHigh', 'AI high ($)', { keyboardType: 'decimal-pad' })}</View>
        </View>
        {field('aiSearchTerms', 'Sold-comp searches (one per line)', { multiline: true })}
        <View style={styles.line}>
          <View style={styles.flex1}>{field('confirmedValue', 'Confirmed value ($)', { keyboardType: 'decimal-pad' })}</View>
          <View style={styles.flex1}>
            {field('valuationDate', 'Valued on', { placeholder: 'YYYY-MM-DD', keyboardType: 'numbers-and-punctuation' })}
          </View>
        </View>
        <Button
          variant="ghost"
          compact
          label="Valued today"
          onPress={() => dispatch({ type: 'set', field: 'valuationDate', value: todayIso() })}
        />
      </Section>

      <Section title="What happens to it">
        <Chips
          options={DISPOSITIONS}
          value={draft.disposition}
          onChange={(v) => dispatch({ type: 'setDisposition', value: v })}
          accessibilityLabel="Disposition"
        />
        {draft.disposition === 'Assigned' ? field('assignedTo', 'Assigned to', { placeholder: 'Name', autoCapitalize: 'words' }) : null}
        {errors.assignedTo && draft.disposition !== 'Assigned' ? (
          <Text style={{ color: colors.confidenceLow }}>{errors.assignedTo}</Text>
        ) : null}
      </Section>

      <Section title="Family history">
        {field('provenance', 'Provenance and stories', {
          multiline: true,
          autoCorrect: true,
          placeholder: 'Who owned it, where it came from, stories… (the keyboard microphone works here)',
        })}
      </Section>

      <UncertainSpansPanel draft={draft} dispatch={dispatch} />

      {saveError ? (
        <Text style={{ color: colors.confidenceLow }} accessibilityRole="alert" selectable>
          Could not save: {saveError}
        </Text>
      ) : null}
    </ScrollView>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={[styles.modes, { borderColor: colors.border }]} accessibilityRole="tablist">
        {(['split', 'photos', 'fields'] as const).map((m) => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === m }}
            style={[styles.mode, mode === m && { backgroundColor: colors.primary }]}
          >
            <Text style={{ color: mode === m ? colors.onPrimary : colors.text, fontWeight: '600' }}>
              {m === 'split' ? 'Side by side' : m === 'photos' ? 'Photos' : 'Fields'}
            </Text>
          </Pressable>
        ))}
      </View>
      {mode === 'photos' ? (
        photosPane
      ) : mode === 'fields' ? (
        fieldsPane
      ) : (
        <View style={[styles.flex1, landscape && styles.row]}>
          <View style={landscape ? styles.flex1 : styles.splitPhotos}>{photosPane}</View>
          <View style={styles.flex1}>{fieldsPane}</View>
        </View>
      )}
      <View style={[styles.bar, { borderColor: colors.border, backgroundColor: colors.background, paddingBottom: BOTTOM_CLEARANCE + insets.bottom }]}>
        <Button label={saving ? 'Saving…' : saveLabel} onPress={() => void save()} disabled={saving} />
      </View>
    </View>
  );
}

/** A field wrapped with its uncertainty highlight and validation error. */
function Flagged({ field, draft, errors, children }: { field: DraftField; draft: ItemDraft; errors: DraftErrors; children: ReactNode }) {
  return (
    <ConfidenceField level={null} spans={openSpansFor(draft, field)} error={errors[field]}>
      {children}
    </ConfidenceField>
  );
}

function Label({ text }: { text: string }) {
  const { colors } = useTheme();
  return <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600' }}>{text}</Text>;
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

const styles = StyleSheet.create({
  root: { flex: 1 },
  modes: { flexDirection: 'row', margin: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, overflow: 'hidden' },
  mode: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  row: { flexDirection: 'row' },
  splitPhotos: { height: '40%' },
  center: { alignItems: 'center', justifyContent: 'center' },
  flex1: { flex: 1 },
  fieldsContent: { padding: 12, gap: 12, paddingBottom: 24 },
  banner: { borderRadius: 10, padding: 10, borderWidth: StyleSheet.hairlineWidth, gap: 2 },
  code: { fontSize: 20, fontWeight: '800' },
  line: { flexDirection: 'row', gap: 8 },
  section: { gap: 8 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginTop: 8 },
  bar: { paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});

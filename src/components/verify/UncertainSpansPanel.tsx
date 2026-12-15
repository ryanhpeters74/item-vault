import type { Dispatch } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { spanTarget, type DraftAction, type DraftSpan, type ItemDraft } from '@/verify/draft';
import { useTheme } from '@/theme/useTheme';

const FIELD_NAMES: Record<string, string> = {
  title: 'Title',
  category: 'Category',
  description: 'Description',
  materials: 'Materials',
  eraOrStyle: 'Era / style',
  makerMarks: 'Maker’s marks',
  conditionNotes: 'Condition',
  aiValueLow: 'AI value (low)',
  aiValueHigh: 'AI value (high)',
  aiSearchTerms: 'Sold-comp searches',
};

function where(s: DraftSpan): string {
  const t = spanTarget(s.field);
  return t ? (FIELD_NAMES[t] ?? t) : `${s.field} (not matched to a field)`;
}

/** Every uncertainty the model reported, resolved or not: nothing is hidden. */
export function UncertainSpansPanel({ draft, dispatch }: { draft: ItemDraft; dispatch: Dispatch<DraftAction> }) {
  const { colors } = useTheme();
  if (draft.spans.length === 0) return null;
  return (
    <View style={[styles.panel, { borderColor: colors.accent, backgroundColor: colors.surface }]}>
      <Text style={[styles.title, { color: colors.accent }]}>What the AI could not confirm</Text>
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>
        Check each against the photos or the item itself, then mark it resolved. The item stays “needs review” until all are.
      </Text>
      {draft.spans.map((s) => (
        <View key={s.key} style={[styles.row, { borderColor: colors.border }]}>
          <View style={styles.text}>
            <Text style={[styles.where, { color: colors.text, textDecorationLine: s.resolved ? 'line-through' : 'none' }]}>
              {where(s)}
            </Text>
            <Text style={{ color: colors.textMuted }}>
              {s.rawGuess ? `Guess: “${s.rawGuess}” · ` : ''}
              {s.reason}
            </Text>
          </View>
          <Button
            compact
            variant={s.resolved ? 'secondary' : 'primary'}
            label={s.resolved ? 'Reopen' : 'Resolved'}
            accessibilityLabel={s.resolved ? `Reopen: ${where(s)}` : `Mark resolved: ${where(s)}`}
            onPress={() => dispatch({ type: 'setSpanResolved', key: s.key, resolved: !s.resolved })}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  title: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  text: { flex: 1, gap: 2 },
  where: { fontWeight: '600' },
});

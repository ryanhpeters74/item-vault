import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { DraftSpan } from '@/verify/draft';
import { useTheme } from '@/theme/useTheme';

/** Highlight level for a field: the model's overall confidence, when it is not high. */
export type FlagLevel = 'low' | 'medium' | null;

interface Props {
  /** Overall AI confidence flag (null when high or not applicable). */
  level: FlagLevel;
  /** Unresolved uncertain spans pointing at this field. */
  spans: readonly DraftSpan[];
  error?: string;
  children: ReactNode;
}

const LEVEL_TEXT = { low: 'Low confidence: check against the photos', medium: 'Medium confidence: check against the photos' } as const;

/**
 * Wraps a field. Low confidence: red border and tint; medium: amber; an uncertain
 * span: dashed accent border plus the model's guess and reason. Color is never the only
 * signal: every flag also shows text.
 */
export function ConfidenceField({ level, spans, error, children }: Props) {
  const { colors } = useTheme();
  const flagged = level !== null || spans.length > 0;
  const borderColor = level === 'low' ? colors.confidenceLow : level === 'medium' ? colors.confidenceMedium : colors.accent;
  const backgroundColor =
    level === 'low' ? colors.confidenceLowBg : level === 'medium' ? colors.confidenceMediumBg : 'transparent';

  return (
    <View
      style={[
        styles.wrap,
        flagged && { borderColor, backgroundColor, borderWidth: 2, borderStyle: level === null ? 'dashed' : 'solid' },
        error ? { borderColor: colors.confidenceLow, borderWidth: 2 } : null,
      ]}
    >
      {level !== null ? (
        <Text style={[styles.flag, { color: level === 'low' ? colors.confidenceLow : colors.confidenceMedium }]}>
          {level === 'low' ? '⚠ ' : '◐ '}
          {LEVEL_TEXT[level]}
        </Text>
      ) : null}
      {children}
      {spans.map((s) => (
        <Text key={s.key} style={[styles.span, { color: colors.accent }]}>
          ? Unsure{s.rawGuess ? ` of “${s.rawGuess}”` : ''}: {s.reason}
        </Text>
      ))}
      {error ? <Text style={[styles.error, { color: colors.confidenceLow }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 10, padding: 8, gap: 6, borderWidth: 0, borderColor: 'transparent' },
  flag: { fontSize: 13, fontWeight: '600' },
  span: { fontSize: 13, fontStyle: 'italic' },
  error: { fontSize: 13, fontWeight: '600' },
});

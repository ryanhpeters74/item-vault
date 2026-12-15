import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { VisionError } from '@/vision/VisionProvider';
import { describeVisionError } from '@/vision/errors';
import { useTheme } from '@/theme/useTheme';
import { Button } from './Button';

const RAW_PREVIEW_CHARS = 20_000;

interface Props {
  error: VisionError;
  /** The provider's raw response, if one arrived. Also kept in extraction_runs. */
  raw: string | null;
  children?: ReactNode;
}

/** Explicit failure state for an extraction: what went wrong, plus the raw response. */
export function VisionErrorPanel({ error, raw, children }: Props) {
  const { colors } = useTheme();
  const [showRaw, setShowRaw] = useState(false);
  const d = describeVisionError(error);
  return (
    <View
      style={[styles.box, { backgroundColor: colors.confidenceLowBg, borderColor: colors.confidenceLow }]}
      accessibilityRole="alert"
    >
      <Text style={[styles.title, { color: colors.confidenceLow }]}>{d.title}</Text>
      <Text style={[styles.kind, { color: colors.textMuted }]}>Error type: {error.kind}</Text>
      <Text style={{ color: colors.text }} selectable>
        {d.detail}
      </Text>
      {raw !== null ? (
        <>
          <Button
            variant="ghost"
            compact
            label={showRaw ? 'Hide raw response' : 'Show raw response'}
            onPress={() => setShowRaw((v) => !v)}
          />
          {showRaw ? (
            <Text style={[styles.raw, { color: colors.text, backgroundColor: colors.surface }]} selectable>
              {raw.length > RAW_PREVIEW_CHARS ? `${raw.slice(0, RAW_PREVIEW_CHARS)}\n…(${raw.length - RAW_PREVIEW_CHARS} more characters)` : raw}
            </Text>
          ) : null}
        </>
      ) : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 12, borderWidth: 1, padding: 12, gap: 8 },
  title: { fontSize: 16, fontWeight: '700' },
  kind: { fontSize: 12 },
  raw: { fontFamily: 'monospace', fontSize: 12, padding: 8, borderRadius: 8 },
  actions: { gap: 8 },
});

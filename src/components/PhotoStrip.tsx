import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SLOT_LABELS } from '@/lib/labels';
import type { PhotoSlot } from '@/schemas/common';
import { useTheme } from '@/theme/useTheme';

export interface StripPhoto {
  key: string;
  uri: string;
  slot: PhotoSlot;
  /** Applied to the thumbnail so it matches the photo's current rotation. */
  rotation?: number;
}

interface Props {
  photos: readonly StripPhoto[];
  selectedKey?: string | null;
  onPress: (key: string, index: number) => void;
  /** When given, each thumbnail shows move-earlier, move-later (within its slot) and remove controls. */
  onMove?: (key: string, delta: -1 | 1) => void;
  onRemove?: (key: string) => void;
}

/** Horizontal thumbnails of an item's photos, each labelled with its slot. */
export function PhotoStrip({ photos, selectedKey, onPress, onMove, onRemove }: Props) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal contentContainerStyle={styles.row} showsHorizontalScrollIndicator={false}>
      {photos.map((p, i) => {
        const selected = p.key === selectedKey;
        const label = `${SLOT_LABELS[p.slot]}, photo ${i + 1} of ${photos.length}`;
        const canEarlier = photos[i - 1]?.slot === p.slot;
        const canLater = photos[i + 1]?.slot === p.slot;
        return (
          <View key={p.key} style={styles.item}>
            <Pressable
              onPress={() => onPress(p.key, i)}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              style={[styles.thumbWrap, { borderColor: selected ? colors.accent : colors.border }]}
            >
              <Image
                source={{ uri: p.uri }}
                style={[styles.thumb, p.rotation ? { transform: [{ rotate: `${p.rotation}deg` }] } : null]}
                resizeMode="contain"
              />
              <Text
                numberOfLines={1}
                style={[styles.badge, { backgroundColor: colors.primary, color: colors.onPrimary }]}
              >
                {SLOT_LABELS[p.slot]}
              </Text>
            </Pressable>
            {onMove || onRemove ? (
              <View style={styles.controls}>
                {onMove ? (
                  <Control label="‹" a11y={`Move ${label} earlier`} disabled={!canEarlier} onPress={() => onMove(p.key, -1)} />
                ) : null}
                {onRemove ? <Control label="✕" a11y={`Remove ${label}`} onPress={() => onRemove(p.key)} danger /> : null}
                {onMove ? (
                  <Control label="›" a11y={`Move ${label} later`} disabled={!canLater} onPress={() => onMove(p.key, 1)} />
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

function Control({
  label,
  a11y,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  a11y: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={[styles.control, { backgroundColor: colors.surface, borderColor: colors.border, opacity: disabled ? 0.3 : 1 }]}
    >
      <Text style={{ color: danger ? colors.confidenceLow : colors.text, fontSize: 16, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  item: { alignItems: 'center', gap: 6 },
  thumbWrap: { width: 84, height: 92, borderWidth: 2, borderRadius: 8, overflow: 'hidden', backgroundColor: '#000' },
  thumb: { width: '100%', height: '100%' },
  badge: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    textAlign: 'center',
    fontSize: 10,
    fontWeight: '700',
    paddingVertical: 2,
  },
  controls: { flexDirection: 'row', gap: 4 },
  control: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

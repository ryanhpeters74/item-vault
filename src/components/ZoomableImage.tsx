import { useMemo } from 'react';
import { Image, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
  type PanGestureActiveEvent,
  type PinchGestureActiveEvent,
  type TapGestureEvent,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const MAX_SCALE = 6;
const DOUBLE_TAP_SCALE = 2.5;

function clamp(v: number, lo: number, hi: number): number {
  'worklet';
  return Math.min(Math.max(v, lo), hi);
}

/** Keeps the zoomed content covering the viewport (no empty gaps at the edges). */
function clampTranslate(t: number, scale: number, size: number): number {
  'worklet';
  const max = ((scale - 1) * size) / 2;
  return clamp(t, -max, max);
}

interface Props {
  uri: string;
  accessibilityLabel: string;
}

/**
 * Pinch to zoom (around the fingers), drag to pan, double-tap to zoom in / reset.
 * Give it a `key` per image so zoom resets when the image changes.
 */
export function ZoomableImage({ uri, accessibilityLabel }: Props) {
  const width = useSharedValue(0);
  const height = useSharedValue(0);
  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);
  const focalX0 = useSharedValue(0);
  const focalY0 = useSharedValue(0);

  const pinch = usePinchGesture(
    useMemo(
      () => ({
        onActivate: (e: PinchGestureActiveEvent) => {
          'worklet';
          startScale.set(scale.value);
          startTx.set(tx.value);
          startTy.set(ty.value);
          focalX0.set(e.focalX - width.value / 2);
          focalY0.set(e.focalY - height.value / 2);
        },
        onUpdate: (e: PinchGestureActiveEvent) => {
          'worklet';
          const s = clamp(startScale.value * e.scale, 1, MAX_SCALE);
          const ratio = s / startScale.value;
          const fx = e.focalX - width.value / 2;
          const fy = e.focalY - height.value / 2;
          // Keep the content point under the starting focal point under the fingers.
          tx.set(clampTranslate(focalX0.value - (focalX0.value - startTx.value) * ratio + (fx - focalX0.value), s, width.value));
          ty.set(clampTranslate(focalY0.value - (focalY0.value - startTy.value) * ratio + (fy - focalY0.value), s, height.value));
          scale.set(s);
        },
      }),
      [scale, tx, ty, startScale, startTx, startTy, focalX0, focalY0, width, height],
    ),
  );

  const pan = usePanGesture(
    useMemo(
      () => ({
        maxPointers: 1,
        onActivate: () => {
          'worklet';
          startTx.set(tx.value);
          startTy.set(ty.value);
        },
        onUpdate: (e: PanGestureActiveEvent) => {
          'worklet';
          tx.set(clampTranslate(startTx.value + e.translationX, scale.value, width.value));
          ty.set(clampTranslate(startTy.value + e.translationY, scale.value, height.value));
        },
      }),
      [scale, tx, ty, startTx, startTy, width, height],
    ),
  );

  const doubleTap = useTapGesture(
    useMemo(
      () => ({
        numberOfTaps: 2,
        onActivate: (e: TapGestureEvent) => {
          'worklet';
          if (scale.value > 1.01) {
            scale.set(withTiming(1));
            tx.set(withTiming(0));
            ty.set(withTiming(0));
            return;
          }
          const s = DOUBLE_TAP_SCALE;
          scale.set(withTiming(s));
          tx.set(withTiming(clampTranslate(-(e.x - width.value / 2) * (s - 1), s, width.value)));
          ty.set(withTiming(clampTranslate(-(e.y - height.value / 2) * (s - 1), s, height.value)));
        },
      }),
      [scale, tx, ty, width, height],
    ),
  );

  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    width.set(e.nativeEvent.layout.width);
    height.set(e.nativeEvent.layout.height);
  };

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.viewport} onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} accessibilityHint="Pinch or double-tap to zoom">
        <Animated.View style={[StyleSheet.absoluteFill, animatedStyle]}>
          <Image source={{ uri }} style={styles.image} resizeMode="contain" />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, overflow: 'hidden', backgroundColor: '#000' },
  image: { flex: 1 },
});

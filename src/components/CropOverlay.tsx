import { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  type PanGestureActiveEvent,
  type PanGestureEvent,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  applyDrag,
  containFit,
  FULL_RECT,
  hitTest,
  rotatedSize,
  type CropHandle,
  type NRect,
  type Rotation,
} from '@/capture/geometry';
import { useTheme } from '@/theme/useTheme';

/** Touch tolerance around handles, in points. */
const HANDLE_TOLERANCE = 28;
const CORNER = 22;

interface Props {
  /** EXIF-oriented preview of the page, unrotated. */
  previewUri: string;
  previewWidth: number;
  previewHeight: number;
  rotation: Rotation;
  /** Fractions of the rotated image; null = whole image. */
  crop: NRect | null;
  onChange: (crop: NRect) => void;
}

/**
 * Shows the page rotated by `rotation` with a crop frame on top. Drag a corner or edge to
 * resize, drag inside to move. The frame follows the finger on the UI thread; the result is
 * reported once, when the finger lifts.
 */
export function CropOverlay({ previewUri, previewWidth, previewHeight, rotation, crop, onChange }: Props) {
  const { colors } = useTheme();
  const [box, setBox] = useState({ width: 0, height: 0 });

  const rotated = rotatedSize(previewWidth, previewHeight, rotation);
  const fit = containFit(rotated.width, rotated.height, box.width, box.height);
  const quarterTurn = rotation % 180 !== 0;
  // The Image is laid out unrotated, centered on the fitted box, then rotated into place.
  const imgW = quarterTurn ? fit.height : fit.width;
  const imgH = quarterTurn ? fit.width : fit.height;

  const rect = useSharedValue<NRect>(crop ?? FULL_RECT);
  const start = useSharedValue<NRect>(crop ?? FULL_RECT);
  const handle = useSharedValue<CropHandle>('none');
  const dispW = useSharedValue(0);
  const dispH = useSharedValue(0);

  useEffect(() => {
    rect.set(crop ?? FULL_RECT);
  }, [crop, rect]);

  useEffect(() => {
    dispW.set(fit.width);
    dispH.set(fit.height);
  }, [fit.width, fit.height, dispW, dispH]);

  const pan = usePanGesture(
    useMemo(
      () => ({
        minDistance: 0,
        onBegin: (e: PanGestureEvent) => {
          'worklet';
          if (dispW.value <= 0 || dispH.value <= 0) return;
          start.set(rect.value);
          handle.set(hitTest(
            rect.value,
            e.x / dispW.value,
            e.y / dispH.value,
            HANDLE_TOLERANCE / dispW.value,
            HANDLE_TOLERANCE / dispH.value,
          ));
        },
        onUpdate: (e: PanGestureActiveEvent) => {
          'worklet';
          if (handle.value === 'none' || dispW.value <= 0) return;
          rect.set(applyDrag(start.value, handle.value, e.translationX / dispW.value, e.translationY / dispH.value));
        },
        onFinalize: () => {
          'worklet';
          if (handle.value !== 'none') {
            handle.set('none');
            scheduleOnRN(onChange, rect.value);
          }
        },
      }),
      [rect, start, handle, dispW, dispH, onChange],
    ),
  );

  const frameStyle = useAnimatedStyle(() => ({
    left: rect.value.x * dispW.value,
    top: rect.value.y * dispH.value,
    width: rect.value.width * dispW.value,
    height: rect.value.height * dispH.value,
  }));
  const maskTop = useAnimatedStyle(() => ({ left: 0, right: 0, top: 0, height: rect.value.y * dispH.value }));
  const maskBottom = useAnimatedStyle(() => ({
    left: 0,
    right: 0,
    top: (rect.value.y + rect.value.height) * dispH.value,
    bottom: 0,
  }));
  const maskLeft = useAnimatedStyle(() => ({
    left: 0,
    top: rect.value.y * dispH.value,
    width: rect.value.x * dispW.value,
    height: rect.value.height * dispH.value,
  }));
  const maskRight = useAnimatedStyle(() => ({
    left: (rect.value.x + rect.value.width) * dispW.value,
    right: 0,
    top: rect.value.y * dispH.value,
    height: rect.value.height * dispH.value,
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ width, height });
  };

  const accent = colors.accent;
  const corner = (pos: object) => [styles.corner, { borderColor: '#fff' }, pos];

  return (
    <View style={styles.container} onLayout={onLayout}>
      {fit.width > 0 ? (
        <>
          <Image
            source={{ uri: previewUri }}
            resizeMode="stretch"
            style={{
              position: 'absolute',
              left: fit.x + (fit.width - imgW) / 2,
              top: fit.y + (fit.height - imgH) / 2,
              width: imgW,
              height: imgH,
              transform: [{ rotate: `${rotation}deg` }],
            }}
            accessibilityIgnoresInvertColors
          />
          <GestureDetector gesture={pan}>
            <View
              style={{ position: 'absolute', left: fit.x, top: fit.y, width: fit.width, height: fit.height }}
              accessible
              accessibilityLabel="Crop frame. Drag the corners or edges to crop, drag inside to move."
            >
              <Animated.View style={[styles.mask, maskTop]} />
              <Animated.View style={[styles.mask, maskBottom]} />
              <Animated.View style={[styles.mask, maskLeft]} />
              <Animated.View style={[styles.mask, maskRight]} />
              <Animated.View style={[styles.frame, { borderColor: accent }, frameStyle]}>
                <View style={[styles.third, styles.vThird, { left: '33.33%' }]} />
                <View style={[styles.third, styles.vThird, { left: '66.66%' }]} />
                <View style={[styles.third, styles.hThird, { top: '33.33%' }]} />
                <View style={[styles.third, styles.hThird, { top: '66.66%' }]} />
                <View style={corner({ left: -3, top: -3, borderLeftWidth: 4, borderTopWidth: 4 })} />
                <View style={corner({ right: -3, top: -3, borderRightWidth: 4, borderTopWidth: 4 })} />
                <View style={corner({ left: -3, bottom: -3, borderLeftWidth: 4, borderBottomWidth: 4 })} />
                <View style={corner({ right: -3, bottom: -3, borderRightWidth: 4, borderBottomWidth: 4 })} />
              </Animated.View>
            </View>
          </GestureDetector>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  mask: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.55)' },
  frame: { position: 'absolute', borderWidth: 2 },
  corner: { position: 'absolute', width: CORNER, height: CORNER },
  third: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.35)' },
  vThird: { top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  hThird: { left: 0, right: 0, height: StyleSheet.hairlineWidth },
});

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { renderProcessed } from '@/capture/imageOps';
import { allProcessed, currentExtraction, isProcessedCurrent, photosKey } from '@/capture/session';
import { deleteFiles, uriOf } from '@/capture/storage';
import { ApiKeyPrompt } from '@/components/ApiKeyPrompt';
import { Button } from '@/components/Button';
import { PhotoStrip } from '@/components/PhotoStrip';
import { VisionErrorPanel } from '@/components/VisionErrorPanel';
import { useDatabase } from '@/db/DatabaseProvider';
import { processedPath } from '@/lib/photoPaths';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';
import { getApiKey } from '@/vision/credentials';
import { describeVisionError } from '@/vision/errors';
import { preparePhotos } from '@/vision/imagePrep';
import { createVisionProvider, getVisionConfig } from '@/vision/registry';
import { extractAndRecord } from '@/vision/runExtraction';
import type { VisionError } from '@/vision/VisionProvider';

type Status = { state: 'processing'; done: number; total: number } | { state: 'ready' } | { state: 'error'; message: string };

type Extraction =
  | { state: 'idle' }
  | { state: 'running'; model: string }
  | { state: 'failed'; error: VisionError; raw: string | null }
  | { state: 'crashed'; message: string };

/** Renders every photo's final (rotated + cropped) image, then identifies the item or skips to manual entry. */
export default function SubmitScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const db = useDatabase();
  const { session, sessionRef, dispatch } = useCaptureSession();
  const [status, setStatus] = useState<Status>({ state: 'processing', done: 0, total: 0 });
  const [extraction, setExtraction] = useState<Extraction>({ state: 'idle' });
  const running = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  // Leaving the screen cancels an identification in flight.
  useEffect(() => () => abortRef.current?.abort(), []);

  const processAll = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      const s = sessionRef.current;
      const todo = s.photos.filter((p) => !isProcessedCurrent(p));
      for (const [i, photo] of todo.entries()) {
        setStatus({ state: 'processing', done: i, total: todo.length });
        const dest = processedPath(s.draftId, photo.id, Date.now());
        const size = await renderProcessed(photo.originalPath, photo.rotation, photo.crop, dest);
        if (photo.processed) deleteFiles([photo.processed.path]);
        dispatch({
          type: 'processed',
          id: photo.id,
          processed: { path: dest, width: size.width, height: size.height, rotation: photo.rotation, crop: photo.crop },
        });
      }
      setStatus({ state: 'ready' });
    } catch (e) {
      setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      running.current = false;
    }
  }, [sessionRef, dispatch]);

  // Runs on arrival and again after returning from the photo editor.
  useFocusEffect(
    useCallback(() => {
      void processAll();
    }, [processAll]),
  );

  const identify = useCallback(async () => {
    const s = sessionRef.current;
    if (!allProcessed(s)) return;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const provider = createVisionProvider(await getVisionConfig(db), { getApiKey });
      setExtraction({ state: 'running', model: provider.model });
      const key = photosKey(s);
      const { result, runId } = await extractAndRecord(
        db,
        provider,
        () => preparePhotos(s.photos.map((p) => ({ slot: p.slot, path: p.processed!.path }))),
        { signal: controller.signal },
      );
      if (result.ok) {
        dispatch({ type: 'extracted', runId, data: result.data, photosKey: key });
        setExtraction({ state: 'idle' });
        if (!controller.signal.aborted) router.push('/capture/review');
      } else {
        dispatch({ type: 'extractionFailed', runId });
        setExtraction({ state: 'failed', error: result.error, raw: result.raw });
      }
    } catch (e) {
      // Settings unreadable or the run could not be recorded: surface it, never swallow it.
      setExtraction({ state: 'crashed', message: e instanceof Error ? e.message : String(e) });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [db, sessionRef, dispatch]);

  const ready = allProcessed(session);
  const identified = currentExtraction(session);
  const busy = extraction.state === 'running';
  const needsKey =
    extraction.state === 'failed' &&
    (extraction.error.kind === 'not_configured' ||
      (extraction.error.kind === 'http' && (extraction.error.status === 401 || extraction.error.status === 403)));

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: BOTTOM_CLEARANCE + insets.bottom, paddingLeft: 12 + insets.left, paddingRight: 12 + insets.right },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.heading, { color: colors.text }]}>
        {session.photos.length} photo{session.photos.length === 1 ? '' : 's'}
      </Text>
      <PhotoStrip
        photos={session.photos.map((p) => {
          const current = p.processed !== null && isProcessedCurrent(p);
          return {
            key: p.id,
            slot: p.slot,
            uri: current ? uriOf(p.processed!.path) : uriOf(p.previewPath),
            rotation: current ? 0 : p.rotation,
          };
        })}
        onPress={(id) => {
          if (!busy) router.push({ pathname: '/capture/photo/[id]', params: { id } });
        }}
      />

      {status.state === 'processing' ? (
        <View style={styles.status}>
          <ActivityIndicator color={colors.primary} />
          <Text style={{ color: colors.textMuted }}>
            Preparing photo {Math.min(status.done + 1, Math.max(status.total, 1))} of {Math.max(status.total, 1)}…
          </Text>
        </View>
      ) : null}

      {status.state === 'error' ? (
        <View style={[styles.errorBox, { backgroundColor: colors.confidenceLowBg }]}>
          <Text style={{ color: colors.confidenceLow, fontWeight: '600' }}>A photo could not be prepared</Text>
          <Text style={{ color: colors.text }}>{status.message}</Text>
          <Button label="Try again" onPress={() => void processAll()} />
        </View>
      ) : null}

      {status.state === 'ready' && !ready && session.photos.length > 0 ? (
        <Button variant="secondary" label="Apply photo edits" onPress={() => void processAll()} />
      ) : null}

      {extraction.state === 'running' ? (
        <View style={[styles.runningBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.status}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.text, flex: 1 }}>
              Identifying the item with {extraction.model}. This can take a minute.
            </Text>
          </View>
          <Button variant="secondary" label="Cancel" onPress={() => abortRef.current?.abort()} />
        </View>
      ) : null}

      {extraction.state === 'failed' ? (
        <VisionErrorPanel error={extraction.error} raw={extraction.raw}>
          {needsKey ? <ApiKeyPrompt onSaved={() => void identify()} /> : null}
          {!needsKey && describeVisionError(extraction.error).retryable ? (
            <Button label="Try again" onPress={() => void identify()} disabled={!ready} />
          ) : null}
        </VisionErrorPanel>
      ) : null}

      {extraction.state === 'crashed' ? (
        <View style={[styles.errorBox, { backgroundColor: colors.confidenceLowBg }]} accessibilityRole="alert">
          <Text style={{ color: colors.confidenceLow, fontWeight: '600' }}>Identification could not run</Text>
          <Text style={{ color: colors.text }} selectable>
            {extraction.message}
          </Text>
        </View>
      ) : null}

      <View style={styles.choices}>
        {identified ? <Button label="Review identification" disabled={busy} onPress={() => router.push('/capture/review')} /> : null}
        <Button
          variant={identified ? 'secondary' : 'primary'}
          label={identified ? 'Identify again' : 'Identify with AI'}
          disabled={!ready || busy}
          onPress={() => void identify()}
        />
        <Text style={[styles.note, { color: colors.textMuted }]}>
          All photos of this item are sent to Anthropic in one request. The answer is a suggestion and a rough value range;
          you check every field against the photos before anything is saved.
        </Text>
        <Button
          variant="secondary"
          label="Enter details by hand"
          disabled={!ready || busy}
          onPress={() => router.push({ pathname: '/capture/review', params: { manual: '1' } })}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 12, gap: 16 },
  heading: { fontSize: 18, fontWeight: '700' },
  status: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  errorBox: { borderRadius: 12, padding: 12, gap: 8 },
  runningBox: { borderRadius: 12, padding: 12, gap: 10, borderWidth: StyleSheet.hairlineWidth },
  choices: { gap: 10 },
  note: { fontSize: 13 },
});

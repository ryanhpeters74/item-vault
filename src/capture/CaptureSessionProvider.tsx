import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react';
import { newUuid } from '@/lib/ids';
import { captureReducer, createSession, type CaptureAction, type CaptureSession } from './session';
import { deleteDraftDir } from './storage';

interface CaptureContextValue {
  session: CaptureSession;
  dispatch: Dispatch<CaptureAction>;
  /** Latest session, readable from event listeners without stale closures. */
  sessionRef: { readonly current: CaptureSession };
  /** True once the photos were saved into an item: leaving must not delete them. */
  committedRef: { readonly current: boolean };
  /** Same as committedRef, as state, so leave guards switch off once the item is saved. */
  committed: boolean;
  /** Starts a fresh capture unless one with unsaved photos is in progress. */
  ensureFresh(): void;
  /** Deletes this capture's files and starts over. */
  discard(): void;
  /** Marks the photos as belonging to a saved item. */
  commit(): void;
}

const CaptureContext = createContext<CaptureContextValue | null>(null);

/** Lives at the app root so the capture screens share one session across navigation. */
export function CaptureSessionProvider({ children }: { children: ReactNode }) {
  const [session, dispatch] = useReducer(captureReducer, undefined, () => createSession(newUuid()));
  const sessionRef = useRef(session);
  // Synced after each commit, before any event handler can run.
  useLayoutEffect(() => {
    sessionRef.current = session;
  }, [session]);
  const committedRef = useRef(false);
  const [committed, setCommitted] = useState(false);

  const reset = useCallback(() => {
    committedRef.current = false;
    setCommitted(false);
    dispatch({ type: 'reset', draftId: newUuid() });
  }, []);

  const ensureFresh = useCallback(() => {
    if (committedRef.current) reset();
  }, [reset]);

  const discard = useCallback(() => {
    if (!committedRef.current) deleteDraftDir(sessionRef.current.draftId);
    reset();
  }, [reset]);

  const commit = useCallback(() => {
    committedRef.current = true;
    setCommitted(true);
  }, []);

  const value = useMemo(
    () => ({ session, dispatch, sessionRef, committedRef, committed, ensureFresh, discard, commit }),
    [session, committed, ensureFresh, discard, commit],
  );
  return <CaptureContext.Provider value={value}>{children}</CaptureContext.Provider>;
}

export function useCaptureSession(): CaptureContextValue {
  const v = useContext(CaptureContext);
  if (!v) throw new Error('useCaptureSession must be used inside <CaptureSessionProvider>');
  return v;
}

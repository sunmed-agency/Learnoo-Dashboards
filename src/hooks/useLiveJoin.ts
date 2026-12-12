'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type LiveJoin } from '@/src/lib/api';

/** Codes the join endpoint refuses with, mapped to a message for the page. */
const REFUSALS: Record<string, string> = {
  not_activated: 'لازم تفعّل المادة أو المحاضرة المباشرة الأول.',
  not_started: 'المحاضرة المباشرة لسه ما بدأتش.',
  join_closed: 'وقت الدخول للمحاضرة المباشرة دي خلص.',
  full: 'المحاضرة المباشرة كملت العدد.',
  ended: 'المحاضرة المباشرة دي مش متاحة دلوقتي.',
  removed: 'المدرس أخرجك من المحاضرة المباشرة دي.',
  no_breakout: 'الغرفة الجانبية دي مش متاحة ليك.',
  unavailable: 'سيرفر البث مش متاح دلوقتي. جرّب تاني بعد شوية.',
};

export type LiveJoinState =
  | { status: 'idle' | 'loading'; data: null; error: null }
  | { status: 'ready'; data: LiveJoin; error: null }
  | { status: 'refused'; data: null; error: { code: string | null; message: string } };

/**
 * Asks the backend to let this user into the live session. The LiveKit
 * server only admits people holding the token it returns, so the room is
 * opened only once this is `ready`.
 */
export function useLiveJoin(roomId: number | string | null | undefined, enabled = true) {
  const [attempt, setAttempt] = useState(0);
  const key = enabled && roomId !== null && roomId !== undefined && roomId !== "" ? `${roomId}:${attempt}` : null;
  // The answer is kept with the request it belongs to, so a new request reads as loading.
  const [result, setResult] = useState<{ key: string; state: LiveJoinState } | null>(null);

  useEffect(() => {
    if (!key || roomId === null || roomId === undefined) return;
    let cancelled = false;
    api.liveRooms.join(roomId).then(
      (res) => { if (!cancelled) setResult({ key, state: { status: "ready", data: res.data, error: null } }); },
      (error: unknown) => {
        if (cancelled) return;
        const code = error instanceof ApiError ? error.code ?? null : null;
        const message = (code && REFUSALS[code])
          || (error instanceof ApiError && error.status > 0 && error.status < 500 ? error.message : "تعذّر الاتصال بالمحاضرة المباشرة. جرّب تاني.");
        setResult({ key, state: { status: "refused", data: null, error: { code, message } } });
      },
    );
    return () => { cancelled = true; };
  }, [key, roomId]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const state: LiveJoinState = !key ? { status: "idle", data: null, error: null }
    : result?.key === key ? result.state : { status: "loading", data: null, error: null };
  return { ...state, retry };
}

'use client';

import type { RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/src/lib/api';

export type UseChapterViewRecordingArgs = {
  chapterId: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  videoSrc: string;
  /** Kept for the callers; the server decides where a view counts (the owner's percentage). */
  viewByMinute?: number;
  /** When false, listeners are not attached (e.g. access denied or no video). */
  enabled: boolean;
  /** Called when the server refuses the watching (e.g. the views are used up for a new opening). */
  onViewRecordError: (message: string) => void;
  /**
   * The server refuses this opening, so the lesson closes: 'views' when the views are used up
   * (the opening that used the last one is never refused; it plays to the end), 'refused' for
   * anything else, with the server's message.
   */
  onLocked?: (reason: 'views' | 'refused', message?: string) => void;
};

/** What the player shows the student about this opening's view. */
export type WatchMeter = {
  /** The state arrived from the server (before that, show nothing). */
  ready: boolean;
  /** False for staff: their watching is never counted. */
  tracked: boolean;
  /** Views left after this one; null = unlimited. */
  remaining: number | null;
  limit: number;
  /** Seconds into the video where the view counts. */
  threshold: number;
  percent: number;
  /** This opening already used a view (it plays on to the end). */
  sessionCounted: boolean;
  /** Changes (Date.now()) when this opening's view was just counted: show the notice. */
  countedAt: number | null;
  /** Where the student stopped last time (seconds). */
  resumeSeconds: number;
  /** The video's current position (seconds), for the countdown. */
  position: number;
  /** The video's length (seconds) once the player knows it; 0 before. */
  duration: number;
  /** The video stopped at the point: the student chooses to count the view or start over. */
  atPoint: boolean;
  /** Reopened on the same device within 10 minutes: the server carries on the last opening (its view is already this one). */
  carriesOn: boolean;
};

/** The student's answers when the video stops at the point (or when resuming past it). */
export type WatchMeterActions = {
  /** Count this opening's view and play on. */
  continueAndCount: () => void;
  /** Go back to the start without counting. */
  startOver: () => void;
  /** The student already agreed (e.g. resuming past the point): count without asking again. */
  allowCount: () => void;
};

/** How often the played seconds are sent. */
export const HEARTBEAT_MS = 15_000;

/** Shown when a lesson is already open on another device (the server says the same on a refused heartbeat). */
export const PLAYING_ELSEWHERE_MESSAGE = 'فيه درس مفتوح على حسابك دلوقتي على جهاز تاني. الفيديو يشتغل على جهاز واحد بس في نفس الوقت، فاقفل الدرس على الجهاز التاني الأول، وبعدين افتحه هنا.';
/** A jump in the video bigger than this between two time updates is a seek, not watching (2x speed ≈ 0.5 s). */
export const MAX_PLAY_STEP_SECONDS = 4;

/** Seconds of video played between two time updates: 0 for a seek, a pause or going back. */
export function playedStep(previous: number | null, current: number): number {
  if (previous === null) return 0;
  const delta = current - previous;
  return delta > 0 && delta <= MAX_PLAY_STEP_SECONDS ? delta : 0;
}

/** What the server says before playing: no view is left for a new opening of the lesson. */
export function viewsUsedUp(state: { watch_access_state?: string; views?: { limit: number; remaining: number | null } }): boolean {
  if (state.watch_access_state === 'view_limit_reached') return true;
  const views = state.views;
  return Boolean(views && views.limit > 0 && views.remaining !== null && views.remaining <= 0);
}

function newSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

const EMPTY_METER: WatchMeter = {
  ready: false, tracked: false, remaining: null, limit: 0, threshold: 0, percent: 0,
  sessionCounted: false, countedAt: null, resumeSeconds: 0, position: 0, duration: 0, atPoint: false, carriesOn: false,
};

/**
 * Counting a view (POST /v1/chapter/:id/watch). Every opening of the lesson is one session.
 * The view counts once the video reaches the owner's share of its length (watching or seeking,
 * it makes no difference); the player tells the server at once when it passes that point, and
 * also every 15 s and on pause, end, hide and close (played seconds feed the watch-time reports).
 * Each opening counts once and plays on to the end; the next opening starts a new count.
 */
export function useChapterViewRecording({
  chapterId,
  videoRef,
  videoSrc,
  enabled,
  onViewRecordError,
  onLocked,
}: UseChapterViewRecordingArgs): WatchMeter & WatchMeterActions {
  const router = useRouter();
  const onErrorRef = useRef(onViewRecordError);
  onErrorRef.current = onViewRecordError;
  const onLockedRef = useRef(onLocked);
  onLockedRef.current = onLocked;
  const [meter, setMeter] = useState<WatchMeter>(EMPTY_METER);

  // Before playing: views left, where the view counts, where the student stopped.
  useEffect(() => {
    setMeter(EMPTY_METER);
    if (!enabled || !Number.isFinite(chapterId)) return;
    let active = true;
    api.chapters.watchState(chapterId)
      .then((s) => {
        if (!active) return;
        // A new opening with no view left: closed before anything plays.
        if (s.tracked && viewsUsedUp(s)) { onLockedRef.current?.('views'); return; }
        // A lesson is open on another device: the first one keeps playing, this one waits.
        if (s.tracked && s.playing_elsewhere) { onLockedRef.current?.('refused', PLAYING_ELSEWHERE_MESSAGE); return; }
        setMeter((m) => ({
          ...m, ready: true, tracked: s.tracked, threshold: s.threshold_seconds, percent: s.percent,
          remaining: s.views?.remaining ?? null, limit: s.views?.limit ?? 0, resumeSeconds: s.resume_seconds ?? 0, carriesOn: Boolean(s.carries_on),
        }));
      })
      .catch(() => { if (active) setMeter((m) => ({ ...m, ready: true, tracked: false })); });
    return () => { active = false; };
  }, [chapterId, enabled]);

  const thresholdRef = useRef(0);
  thresholdRef.current = meter.threshold;
  const actionsRef = useRef<WatchMeterActions>({ continueAndCount: () => undefined, startOver: () => undefined, allowCount: () => undefined });

  useEffect(() => {
    if (!enabled || !videoSrc || !Number.isFinite(chapterId)) return;

    const sessionId = newSessionId();
    let pending = 0;
    let lastTime: number | null = null;
    let inFlight = false;
    let stopped = false;
    let cancelled = false;
    let sessionCounted = false;
    let crossing = false;
    // Stopped at the point, waiting for the student's choice; and whether they agreed to count.
    let holding = false;
    let agreed = false;
    let shownSecond = -1;
    let detach: (() => void) | undefined;

    const raf = window.requestAnimationFrame(() => {
      if (cancelled) return;
      const el = videoRef.current;

      const send = async (keepalive = false, force = false, closing = false) => {
        if (stopped || (inFlight && !keepalive)) return false;
        // Without a <video> (embedded player) the visible time stands in for the played time.
        const watched = el ? Math.floor(pending) : HEARTBEAT_MS / 1000;
        if (el && watched < 1 && !force) return false;
        if (el) pending -= watched;
        const threshold = thresholdRef.current;
        const raw = Math.max(0, Math.floor(el?.currentTime ?? 0));
        // Until the student agrees, the point is not reached, wherever the player is: a seek past
        // it used to reach the server (on the pause a seek causes) before the question showed.
        const mayCount = !el || agreed || sessionCounted;
        const position = !mayCount && threshold > 0 ? Math.min(raw, threshold - 1) : raw;
        const duration = el && Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration) : undefined;
        inFlight = true;
        try {
          const result = await api.chapters.watchHeartbeat(chapterId, { session_id: sessionId, watched, position, duration, agreed: mayCount, ...(closing ? { closing: true } : {}) }, keepalive);
          if (result?.tracked && !keepalive) {
            sessionCounted = Boolean(result.session_counted);
            setMeter((m) => ({
              ...m,
              threshold: result.threshold_seconds ?? m.threshold,
              remaining: result.views?.remaining ?? m.remaining,
              limit: result.views?.limit ?? m.limit,
              sessionCounted,
              countedAt: result.counted ? Date.now() : m.countedAt,
            }));
          }
          if (result?.counted && !keepalive) router.refresh();
          return true;
        } catch (err) {
          if (err instanceof ApiError && err.status === 403) {
            // A new opening after the views were used up (or access lost): stop playing.
            stopped = true;
            el?.pause();
            const message = err.message || 'You cannot watch this lesson.';
            if (onLockedRef.current) onLockedRef.current(/maximum number of views/i.test(message) ? 'views' : 'refused', message);
            else onErrorRef.current(message);
          } else if (el) {
            // Network or server trouble: keep the seconds for the next heartbeat.
            pending += watched;
          }
          return false;
        } finally {
          inFlight = false;
        }
      };

      const onTimeUpdate = () => {
        if (!el) return;
        const now = el.currentTime;
        if (!el.paused && !el.seeking) pending += playedStep(lastTime, now);
        lastTime = now;
        const second = Math.floor(now);
        const length = Number.isFinite(el.duration) && el.duration > 0 ? Math.floor(el.duration) : 0;
        if (second !== shownSecond) { shownSecond = second; setMeter((m) => (m.position === second && m.duration === length ? m : { ...m, position: second, duration: length })); }
        const threshold = thresholdRef.current;
        if (sessionCounted || threshold <= 0 || now < threshold) return;
        if (!agreed) {
          // Reached the point (watching or seeking): stop and ask before counting.
          if (!holding) {
            holding = true;
            el.pause();
            setMeter((m) => ({ ...m, atPoint: true }));
          }
          return;
        }
        // Agreed: tell the server now, not at the next heartbeat.
        if (!crossing) {
          crossing = true;
          void send(false, true).then((ok) => { if (!ok) crossing = false; });
        }
      };
      const resetClock = () => { lastTime = el ? el.currentTime : null; };
      // While waiting for the choice the video stays stopped (keyboard / controls included).
      // Refused by the server: it stays stopped too.
      const onPlay = () => { if (holding || stopped) el?.pause(); };

      actionsRef.current = {
        continueAndCount: () => {
          agreed = true;
          holding = false;
          setMeter((m) => ({ ...m, atPoint: false }));
          crossing = true;
          void send(false, true).then((ok) => { if (!ok) crossing = false; });
          void el?.play().catch(() => undefined);
        },
        startOver: () => {
          holding = false;
          setMeter((m) => ({ ...m, atPoint: false }));
          if (el) { el.currentTime = 0; lastTime = 0; void el.play().catch(() => undefined); }
        },
        allowCount: () => { agreed = true; },
      };
      const onPauseOrEnd = () => { void send(); };
      const onHide = () => { if (document.visibilityState === 'hidden') void send(true); };
      // The page is closing: the last heartbeat lets go of the account, so another device may play.
      const onPageHide = () => { void send(true, true, true); };

      if (el) {
        el.addEventListener('timeupdate', onTimeUpdate);
        el.addEventListener('seeked', onTimeUpdate);
        el.addEventListener('loadedmetadata', onTimeUpdate);
        el.addEventListener('play', onPlay);
        el.addEventListener('seeking', resetClock);
        el.addEventListener('playing', resetClock);
        el.addEventListener('pause', onPauseOrEnd);
        el.addEventListener('ended', onPauseOrEnd);
      }
      document.addEventListener('visibilitychange', onHide);
      window.addEventListener('pagehide', onPageHide);
      // Paused or not, the open lesson keeps telling the server it is here: while it does,
      // another device may not play (the first one keeps the account).
      const interval = window.setInterval(() => {
        if (!el && document.visibilityState !== 'visible') return;
        void send(false, true);
      }, HEARTBEAT_MS);

      detach = () => {
        window.clearInterval(interval);
        if (el) {
          el.removeEventListener('timeupdate', onTimeUpdate);
          el.removeEventListener('seeked', onTimeUpdate);
          el.removeEventListener('loadedmetadata', onTimeUpdate);
          el.removeEventListener('play', onPlay);
          el.removeEventListener('seeking', resetClock);
          el.removeEventListener('playing', resetClock);
          el.removeEventListener('pause', onPauseOrEnd);
          el.removeEventListener('ended', onPauseOrEnd);
        }
        document.removeEventListener('visibilitychange', onHide);
        window.removeEventListener('pagehide', onPageHide);
        // Leaving the lesson inside the site: send what is left and let go of the account.
        void send(true, true, true);
      };
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      detach?.();
    };
  }, [chapterId, enabled, router, videoRef, videoSrc]);

  return {
    ...meter,
    continueAndCount: () => actionsRef.current.continueAndCount(),
    startOver: () => actionsRef.current.startOver(),
    allowCount: () => actionsRef.current.allowCount(),
  };
}

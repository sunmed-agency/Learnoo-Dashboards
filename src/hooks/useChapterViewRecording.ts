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
};

/** How often the played seconds are sent. */
export const HEARTBEAT_MS = 15_000;
/** A jump in the video bigger than this between two time updates is a seek, not watching (2x speed ≈ 0.5 s). */
export const MAX_PLAY_STEP_SECONDS = 4;

/** Seconds of video played between two time updates: 0 for a seek, a pause or going back. */
export function playedStep(previous: number | null, current: number): number {
  if (previous === null) return 0;
  const delta = current - previous;
  return delta > 0 && delta <= MAX_PLAY_STEP_SECONDS ? delta : 0;
}

function newSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

const EMPTY_METER: WatchMeter = {
  ready: false, tracked: false, remaining: null, limit: 0, threshold: 0, percent: 0,
  sessionCounted: false, countedAt: null, resumeSeconds: 0, position: 0, duration: 0,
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
}: UseChapterViewRecordingArgs): WatchMeter {
  const router = useRouter();
  const onErrorRef = useRef(onViewRecordError);
  onErrorRef.current = onViewRecordError;
  const [meter, setMeter] = useState<WatchMeter>(EMPTY_METER);

  // Before playing: views left, where the view counts, where the student stopped.
  useEffect(() => {
    setMeter(EMPTY_METER);
    if (!enabled || !Number.isFinite(chapterId)) return;
    let active = true;
    api.chapters.watchState(chapterId)
      .then((s) => {
        if (!active) return;
        setMeter((m) => ({
          ...m, ready: true, tracked: s.tracked, threshold: s.threshold_seconds, percent: s.percent,
          remaining: s.views?.remaining ?? null, limit: s.views?.limit ?? 0, resumeSeconds: s.resume_seconds ?? 0,
        }));
      })
      .catch(() => { if (active) setMeter((m) => ({ ...m, ready: true, tracked: false })); });
    return () => { active = false; };
  }, [chapterId, enabled]);

  const thresholdRef = useRef(0);
  thresholdRef.current = meter.threshold;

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
    let shownSecond = -1;
    let detach: (() => void) | undefined;

    const raf = window.requestAnimationFrame(() => {
      if (cancelled) return;
      const el = videoRef.current;

      const send = async (keepalive = false, force = false) => {
        if (stopped || (inFlight && !keepalive)) return false;
        // Without a <video> (embedded player) the visible time stands in for the played time.
        const watched = el ? Math.floor(pending) : HEARTBEAT_MS / 1000;
        if (el && watched < 1 && !force) return false;
        if (el) pending -= watched;
        const position = Math.max(0, Math.floor(el?.currentTime ?? 0));
        const duration = el && Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration) : undefined;
        inFlight = true;
        try {
          const result = await api.chapters.watchHeartbeat(chapterId, { session_id: sessionId, watched, position, duration }, keepalive);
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
            onErrorRef.current(err.message || 'You cannot watch this lesson.');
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
        // Passed the point (watching or seeking): tell the server now, not at the next heartbeat.
        const threshold = thresholdRef.current;
        if (!sessionCounted && !crossing && threshold > 0 && now >= threshold) {
          crossing = true;
          void send(false, true).then((ok) => { if (!ok) crossing = false; });
        }
      };
      const resetClock = () => { lastTime = el ? el.currentTime : null; };
      const onPauseOrEnd = () => { void send(); };
      const onHide = () => { if (document.visibilityState === 'hidden') void send(true); };
      const onPageHide = () => { void send(true); };

      if (el) {
        el.addEventListener('timeupdate', onTimeUpdate);
        el.addEventListener('seeked', onTimeUpdate);
        el.addEventListener('loadedmetadata', onTimeUpdate);
        el.addEventListener('seeking', resetClock);
        el.addEventListener('playing', resetClock);
        el.addEventListener('pause', onPauseOrEnd);
        el.addEventListener('ended', onPauseOrEnd);
      }
      document.addEventListener('visibilitychange', onHide);
      window.addEventListener('pagehide', onPageHide);
      const interval = window.setInterval(() => {
        if (!el && document.visibilityState !== 'visible') return;
        void send();
      }, HEARTBEAT_MS);

      detach = () => {
        window.clearInterval(interval);
        if (el) {
          el.removeEventListener('timeupdate', onTimeUpdate);
          el.removeEventListener('seeked', onTimeUpdate);
          el.removeEventListener('loadedmetadata', onTimeUpdate);
          el.removeEventListener('seeking', resetClock);
          el.removeEventListener('playing', resetClock);
          el.removeEventListener('pause', onPauseOrEnd);
          el.removeEventListener('ended', onPauseOrEnd);
        }
        document.removeEventListener('visibilitychange', onHide);
        window.removeEventListener('pagehide', onPageHide);
        // Leaving the lesson inside the site: send what is left.
        if (el) void send(true);
      };
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      detach?.();
    };
  }, [chapterId, enabled, router, videoRef, videoSrc]);

  return meter;
}

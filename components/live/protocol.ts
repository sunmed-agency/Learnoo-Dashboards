import type { Participant } from 'livekit-client';

/**
 * What travels between clients in a Learnoo live room besides audio and
 * video: LiveKit data messages on these topics (the server stamps the
 * sender, so a student cannot pose as the teacher). The app speaks the same.
 */
export const TOPIC = {
  chat: 'learnoo.chat',
  hand: 'learnoo.hand',
  reaction: 'learnoo.reaction',
  /** The host tells everyone to reload something: polls, breakouts, state. */
  refresh: 'learnoo.refresh',
  /** Sent by the server to a student just before taking them out. */
  removed: 'learnoo.removed',
} as const;

export interface ChatMessage { id: string; text: string; ts: number }
export interface HandMessage { raised: boolean }
export interface ReactionMessage { emoji: string }
export interface RefreshMessage { what: 'polls' | 'breakouts' | 'state' }

export const REACTIONS = ['👍', '👏', '❤️', '😂', '😮', '🎉'] as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encode(value: unknown): Uint8Array<ArrayBuffer> {
  return new Uint8Array(encoder.encode(JSON.stringify(value)));
}

export function decode<T>(payload: Uint8Array): T | null {
  try {
    return JSON.parse(decoder.decode(payload)) as T;
  } catch {
    return null;
  }
}

/** Set by the backend on each participant (LiveSession::participantMetadata). */
export interface ParticipantMeta { role: 'host' | 'student'; waiting: boolean; can_speak: boolean }

export function participantMeta(p: Participant | undefined): ParticipantMeta {
  const fallback: ParticipantMeta = { role: 'student', waiting: false, can_speak: false };
  if (!p?.metadata) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(p.metadata) as Partial<ParticipantMeta>) };
  } catch {
    return fallback;
  }
}

/** Set by the backend on the room (LiveSession::roomMetadata). */
export interface RoomMeta {
  title?: string;
  chat: boolean;
  waiting_room: boolean;
  started: boolean;
  /** The host paused the recording; it goes on when they resume. */
  recording_paused?: boolean;
  breakouts: { number: number; name: string; user_ids: string[] }[];
}

export function roomMeta(metadata: string | undefined | null, fallback: Partial<RoomMeta> = {}): RoomMeta {
  const base: RoomMeta = { chat: true, waiting_room: false, started: false, breakouts: [], ...fallback };
  if (!metadata) return base;
  try {
    return { ...base, ...(JSON.parse(metadata) as Partial<RoomMeta>) };
  } catch {
    return base;
  }
}

export function initials(name: string | undefined): string {
  const parts = (name || '?').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?';
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

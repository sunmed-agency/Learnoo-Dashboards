'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Track, type Participant } from 'livekit-client';
import { VideoTrack, useIsSpeaking, useTracks, type TrackReferenceOrPlaceholder } from '@livekit/components-react';
import { Hand, MicOff, MonitorUp } from 'lucide-react';
import { initials, participantMeta } from './protocol';
import type { LiveText } from './text';
import { useShallow } from 'zustand/react/shallow';
import { DualMotionWatermark } from '@/components/student/watermark/DualMotionWatermark';
import { usePlatformFeature } from '@/src/hooks';
import { resolveEnabledWatermarkBucket } from '@/src/lib/watermark-from-features';
import { buildWatermarkText } from '@/src/lib/watermark-text';
import { useAuthStore } from '@/src/stores/authStore';

function isTrackRef(ref: TrackReferenceOrPlaceholder): ref is TrackReferenceOrPlaceholder & { publication: NonNullable<TrackReferenceOrPlaceholder['publication']> } {
  return !!ref.publication;
}

function Tile({ trackRef, hands, t, large = false }: { trackRef: TrackReferenceOrPlaceholder; hands: Set<string>; t: LiveText; large?: boolean }) {
  const participant = trackRef.participant;
  const speaking = useIsSpeaking(participant);
  const meta = participantMeta(participant);
  const screen = trackRef.source === Track.Source.ScreenShare;
  const hasVideo = isTrackRef(trackRef) && !trackRef.publication.isMuted && (trackRef.publication.isSubscribed || participant.isLocal);
  const micOff = !participant.isMicrophoneEnabled;
  return (
    <div className={`relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl bg-slate-800 ${speaking && !screen ? 'ring-2 ring-emerald-400' : 'ring-1 ring-slate-700'}`}>
      {hasVideo ? (
        <VideoTrack trackRef={trackRef as never} className={`h-full w-full ${screen ? 'object-contain bg-black' : 'object-cover'} ${participant.isLocal && !screen ? '-scale-x-100' : ''}`} />
      ) : (
        <div className={`flex items-center justify-center rounded-full bg-blue-600 font-bold text-white ${large ? 'h-28 w-28 text-4xl' : 'h-14 w-14 text-lg'}`}>{initials(participant.name)}</div>
      )}
      <div className="absolute bottom-2 start-2 flex max-w-[85%] items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-xs text-white">
        {screen ? <MonitorUp className="h-3.5 w-3.5 shrink-0" /> : micOff ? <MicOff className="h-3.5 w-3.5 shrink-0 text-red-400" /> : null}
        <span className="truncate">{participant.name || participant.identity}{participant.isLocal ? ` (${t.you})` : ''}{meta.role === 'host' ? ` · ${t.host}` : ''}</span>
      </div>
      {hands.has(participant.identity) && !screen ? (
        <div className="absolute top-2 end-2 rounded-full bg-amber-400 p-1.5 text-slate-900"><Hand className="h-4 w-4" /></div>
      ) : null}
    </div>
  );
}

/**
 * Columns that give the biggest 16:9 tiles in a box of this size, so a
 * portrait phone stacks two people instead of squeezing them side by side.
 */
export function bestColumns(count: number, width: number, height: number): number {
  if (count <= 1 || width <= 0 || height <= 0) return 1;
  let best = 1;
  let bestSize = 0;
  for (let cols = 1; cols <= Math.min(5, count); cols++) {
    const rows = Math.ceil(count / cols);
    const tileW = Math.min(width / cols, (height / rows) * (16 / 9));
    if (tileW > bestSize + 0.5) { bestSize = tileW; best = cols; }
  }
  return best;
}

function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/**
 * The student's watermark: the platform's own settings (Settings → Watermark →
 * live streams, else lessons); without them, their name and phone moving now and then.
 * On the teacher's whiteboard (white) it is drawn in black so it shows.
 */
function Watermark({ text, onBoard }: { text: string; onBoard: boolean }) {
  const user = useAuthStore(useShallow((s) => s.user));
  const { data: features } = usePlatformFeature();
  const resolution = useMemo(() => (features?.length ? resolveEnabledWatermarkBucket(features, 'liveStreams') : null), [features]);
  if (resolution) {
    const config = resolution.config;
    return (
      <DualMotionWatermark text={buildWatermarkText(user, config) || text} color={onBoard ? '#000000' : config.color}
        opacityPercent={onBoard ? Math.max(config.opacity, 25) : config.opacity} size={config.size} rotation={config.rotation} config={config} className="z-20" />
    );
  }
  return <SimpleWatermark text={text} onBoard={onBoard} />;
}

function SimpleWatermark({ text, onBoard }: { text: string; onBoard: boolean }) {
  const [spot, setSpot] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSpot((s) => (s + 1) % 5), 20000);
    return () => window.clearInterval(id);
  }, []);
  const places = ['top-[12%] start-[8%]', 'top-[40%] end-[10%]', 'bottom-[18%] start-[20%]', 'top-[25%] start-[45%]', 'bottom-[30%] end-[25%]'];
  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none overflow-hidden">
      <span className={`absolute ${places[spot]} -rotate-12 text-lg font-bold transition-all duration-1000 sm:text-2xl ${onBoard ? 'text-black/35' : 'text-white/25'}`} style={onBoard ? undefined : { textShadow: '0 0 4px rgba(0,0,0,.4)' }} dir="ltr">{text}</span>
    </div>
  );
}

export default function Stage({ view, hands, t, watermark, whiteboard, emptyText }: {
  view: 'speaker' | 'gallery';
  hands: Set<string>;
  t: LiveText;
  watermark?: string | null;
  /** The host's own whiteboard, drawn in place of their shared screen. */
  whiteboard?: React.ReactNode;
  emptyText: string;
}) {
  const [box, size] = useBoxSize<HTMLDivElement>();
  const cameras = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const screens = useTracks([Track.Source.ScreenShare], { onlySubscribed: false });

  const isHost = (p: Participant) => participantMeta(p).role === 'host';
  // Teacher first, then whoever has a camera on or may talk, then the rest.
  const ordered = useMemo(() => [...cameras].sort((a, b) => {
    const score = (r: TrackReferenceOrPlaceholder) => (isHost(r.participant) ? 0 : 2) - (r.publication && !r.publication.isMuted ? 1 : 0) - (r.participant.isSpeaking ? 0.5 : 0);
    return score(a) - score(b);
  }), [cameras]);

  const screen = screens.find((s) => s.publication && !s.publication.isMuted);
  const host = ordered.find((r) => isHost(r.participant));
  const main = screen ?? host ?? ordered.find((r) => r.participant.isSpeaking) ?? ordered[0];
  const ownBoard = whiteboard && screen?.participant.isLocal;

  const strip = ordered.filter((r) => r !== main && (isHost(r.participant) || (r.publication && !r.publication.isMuted) || r.participant.isSpeaking || hands.has(r.participant.identity))).slice(0, 12);

  return (
    <div ref={box} className="relative flex h-full min-h-0 w-full flex-col gap-2 p-1.5 sm:p-2">
      {view === 'gallery' && !screen ? (
        <div className="grid h-full min-h-0 flex-1 auto-rows-fr gap-2" style={{ gridTemplateColumns: `repeat(${bestColumns(Math.min(25, ordered.length), size.width, size.height)}, minmax(0, 1fr))` }}>
          {ordered.slice(0, 25).map((r) => <Tile key={`${r.participant.identity}-${r.source}`} trackRef={r} hands={hands} t={t} />)}
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1">
            {whiteboard && (ownBoard || !screen) ? whiteboard : main ? <Tile trackRef={main} hands={hands} t={t} large /> : (
              <div className="flex h-full items-center justify-center rounded-xl bg-slate-800 p-6 text-center text-slate-300">{emptyText}</div>
            )}
          </div>
          {strip.length > 0 || (screen && host) ? (
            <div className="flex h-20 shrink-0 gap-2 overflow-x-auto sm:h-28">
              {(screen && host ? [host, ...strip.filter((r) => r !== host)] : strip).map((r) => (
                <div key={`${r.participant.identity}-${r.source}`} className="aspect-video h-full shrink-0"><Tile trackRef={r} hands={hands} t={t} /></div>
              ))}
            </div>
          ) : null}
        </>
      )}
      {watermark ? <Watermark text={watermark} onBoard={!!screen && screen.publication?.trackName === 'whiteboard'} /> : null}
    </div>
  );
}

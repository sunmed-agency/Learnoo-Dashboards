'use client';

import { useEffect, useMemo, useState } from 'react';
import { Track, type Participant } from 'livekit-client';
import { VideoTrack, useIsSpeaking, useTracks, type TrackReferenceOrPlaceholder } from '@livekit/components-react';
import { Hand, MicOff, MonitorUp } from 'lucide-react';
import { initials, participantMeta } from './protocol';
import type { LiveText } from './text';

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

/** Text drawn over the student's view: their name and phone, moving now and then. */
function Watermark({ text }: { text: string }) {
  const [spot, setSpot] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSpot((s) => (s + 1) % 5), 20000);
    return () => window.clearInterval(id);
  }, []);
  const places = ['top-[12%] start-[8%]', 'top-[40%] end-[10%]', 'bottom-[18%] start-[20%]', 'top-[25%] start-[45%]', 'bottom-[30%] end-[25%]'];
  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none overflow-hidden">
      <span className={`absolute ${places[spot]} -rotate-12 text-lg font-bold text-white/25 transition-all duration-1000 sm:text-2xl`} style={{ textShadow: '0 0 4px rgba(0,0,0,.4)' }} dir="ltr">{text}</span>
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
    <div className="relative flex h-full min-h-0 w-full flex-col gap-2 p-2">
      {view === 'gallery' && !screen ? (
        <div className="grid h-full min-h-0 flex-1 auto-rows-fr gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(5, Math.max(1, Math.ceil(Math.sqrt(ordered.length))))}, minmax(0, 1fr))` }}>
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
            <div className="flex h-24 shrink-0 gap-2 overflow-x-auto sm:h-28">
              {(screen && host ? [host, ...strip.filter((r) => r !== host)] : strip).map((r) => (
                <div key={`${r.participant.identity}-${r.source}`} className="aspect-video h-full shrink-0"><Tile trackRef={r} hands={hands} t={t} /></div>
              ))}
            </div>
          ) : null}
        </>
      )}
      {watermark ? <Watermark text={watermark} /> : null}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DisconnectReason, Room, RoomEvent, VideoPresets } from 'livekit-client';
import { TOPIC } from './protocol';
import { RoomAudioRenderer, RoomContext, useStartAudio } from '@livekit/components-react';
import { Loader2, Mic, MicOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { api, ApiError, type LiveJoin } from '@/src/lib/api';
import MeetingRoom from './MeetingRoom';
import { useLiveText, type LiveText } from './text';

type Phase = 'prejoin' | 'connecting' | 'room' | 'ended' | 'removed' | 'left' | 'error';

function newRoom(): Room {
  return new Room({
    adaptiveStream: true,
    dynacast: true,
    videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
    publishDefaults: { simulcast: true, videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360], screenShareEncoding: { maxBitrate: 2_500_000, maxFramerate: 15 } },
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

function PreJoin({ t, host, name, onJoin }: { t: LiveText; host: boolean; name: string; onJoin: (choices: { mic: boolean; cam: boolean }) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [mic, setMic] = useState(host);
  const [cam, setCam] = useState(host);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!host || !cam) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices?.getUserMedia({ video: true }).then((s) => {
      if (cancelled) { s.getTracks().forEach((x) => x.stop()); return; }
      stream = s;
      if (video.current) video.current.srcObject = s;
    }).catch(() => setError(t.errorDevices));
    return () => { cancelled = true; stream?.getTracks().forEach((x) => x.stop()); };
  }, [host, cam, t]);

  return (
    <div className="flex h-full items-center justify-center bg-[#0B1220] p-4 text-white">
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-slate-800/80 p-5 text-center shadow-xl">
        <h2 className="text-xl font-bold">{t.prejoinTitle}</h2>
        {host ? (
          <div className="relative mx-auto aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
            {cam ? <video ref={video} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" /> : <div className="flex h-full items-center justify-center text-slate-400">{t.cameraOff}</div>}
          </div>
        ) : null}
        <p className="text-sm text-slate-300">{host ? t.prejoinHost : t.prejoinStudent}</p>
        <p className="text-sm font-bold">{name}</p>
        {host ? (
          <div className="flex justify-center gap-3">
            <button type="button" onClick={() => setMic(!mic)} className={`rounded-full p-3 ${mic ? 'bg-white/15' : 'bg-red-600'}`} aria-label={t.microphone}>{mic ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}</button>
            <button type="button" onClick={() => setCam(!cam)} className={`rounded-full p-3 ${cam ? 'bg-white/15' : 'bg-red-600'}`} aria-label={t.camera}>{cam ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}</button>
          </div>
        ) : null}
        {error ? <p className="text-xs text-amber-300">{error}</p> : null}
        <button type="button" onClick={() => onJoin({ mic, cam })} className="w-full rounded-xl bg-blue-600 py-3 font-bold hover:bg-blue-500">{t.join}</button>
      </div>
    </div>
  );
}

/** Browsers block sound until a click; this button appears only then. */
function StartAudioButton({ room, t }: { room: Room; t: LiveText }) {
  const { mergedProps, canPlayAudio } = useStartAudio({ room, props: {} });
  if (canPlayAudio) return null;
  return (
    <button type="button" {...mergedProps} className="absolute bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white shadow-lg">
      <Volume2 className="h-4 w-4" />{t.speaker}
    </button>
  );
}

/**
 * A Learnoo live session on LiveKit, for the teacher (host) or a student.
 * `initial` comes from POST /v1/live-room/{id}/join; moving between side
 * rooms asks for a new token the same way.
 */
export default function LiveKitMeeting({ roomId, initial, onExit }: { roomId: number | string; initial: LiveJoin; onExit: () => void }) {
  const { t, rtl } = useLiveText();
  const host = initial.role === 'host';
  const [join, setJoin] = useState<LiveJoin>(initial);
  const [room, setRoom] = useState<Room | null>(null);
  const [phase, setPhase] = useState<Phase>('prejoin');
  const [message, setMessage] = useState<string | null>(null);
  const choices = useRef({ mic: host, cam: host });
  const leaving = useRef(false);
  const moving = useRef(false);

  const connect = useCallback(async (target: LiveJoin) => {
    setPhase('connecting');
    const next = newRoom();
    try {
      await next.connect(target.url!, target.token!, { autoSubscribe: true });
      setRoom(next);
      setJoin(target);
      setPhase('room');
      if (target.role === 'host' || target.can_speak) {
        if (choices.current.mic) await next.localParticipant.setMicrophoneEnabled(true).catch(() => undefined);
        if (choices.current.cam) await next.localParticipant.setCameraEnabled(true).catch(() => undefined);
      }
    } catch {
      await next.disconnect();
      setMessage(t.errorConnect);
      setPhase('error');
    }
  }, [t]);

  const moveTo = useCallback(async (breakout: number | null) => {
    moving.current = true;
    try {
      const res = await api.liveRooms.join(roomId, breakout);
      if (room) { choices.current = { mic: room.localParticipant.isMicrophoneEnabled, cam: room.localParticipant.isCameraEnabled }; await room.disconnect(); }
      await connect(res.data);
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : t.errorConnect);
      setPhase('error');
    } finally {
      moving.current = false;
    }
  }, [roomId, room, connect, t]);

  // How the room ended for us.
  useEffect(() => {
    if (!room) return;
    const onDisconnected = (reason?: DisconnectReason) => {
      if (leaving.current || moving.current) return;
      if (reason === DisconnectReason.ROOM_DELETED) {
        // A side room closing sends its students back to the main room.
        if (join.breakout) { void moveTo(null); return; }
        setPhase('ended');
      } else if (reason === DisconnectReason.PARTICIPANT_REMOVED) setPhase('removed');
      else if (reason === DisconnectReason.CLIENT_INITIATED) setPhase('left');
      else { setMessage(t.errorConnect); setPhase('error'); }
    };
    // The server tells a student before taking them out, so the screen closes whatever the disconnect says.
    const onData = (_payload: Uint8Array, from?: unknown, _kind?: unknown, topic?: string) => {
      if (from || topic !== TOPIC.removed) return;
      leaving.current = true;
      setPhase('removed');
      void room.disconnect();
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    room.on(RoomEvent.DataReceived, onData);
    return () => { room.off(RoomEvent.Disconnected, onDisconnected); room.off(RoomEvent.DataReceived, onData); };
  }, [room, join.breakout, moveTo, t]);

  useEffect(() => () => { leaving.current = true; void room?.disconnect(); }, [room]);

  const leave = async () => { leaving.current = true; await room?.disconnect(); setPhase('left'); };
  const endForAll = async () => {
    leaving.current = true;
    try { await api.liveRooms.end(roomId); } catch { /* still leave */ }
    await room?.disconnect();
    setPhase('ended');
  };
  const rejoin = async () => {
    leaving.current = false;
    try { const res = await api.liveRooms.join(roomId); await connect(res.data); } catch (e) { setMessage(e instanceof ApiError ? e.message : t.errorConnect); setPhase('error'); }
  };

  const final = (title: string, canRejoin: boolean) => (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#0B1220] p-6 text-center text-white">
      <h2 className="text-xl font-bold">{title}</h2>
      {message && phase === 'error' ? <p className="text-sm text-slate-300">{message}</p> : null}
      <div className="flex gap-2">
        {canRejoin ? <button type="button" onClick={rejoin} className="rounded-xl bg-blue-600 px-4 py-2 font-bold">{t.rejoin}</button> : null}
        <button type="button" onClick={onExit} className="rounded-xl bg-white/10 px-4 py-2">{t.back}</button>
      </div>
    </div>
  );

  return (
    <div className="relative h-full w-full" dir={rtl ? 'rtl' : 'ltr'}>
      <style>{'@keyframes lkFloat{0%{transform:translateY(0) scale(1);opacity:1}100%{transform:translateY(-260px) scale(1.4);opacity:0}}'}</style>
      {phase === 'prejoin' ? <PreJoin t={t} host={host} name={initial.name || ''} onJoin={(c) => { choices.current = c; void connect(join); }} /> : null}
      {phase === 'connecting' ? <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#0B1220] text-white"><Loader2 className="h-8 w-8 animate-spin" />{t.connecting}</div> : null}
      {phase === 'room' && room ? (
        <RoomContext.Provider value={room}>
          <MeetingRoom key={join.room} roomId={roomId} join={join} t={t} onLeave={leave} onEndForAll={endForAll} onMoveBreakout={(n) => void moveTo(n)} />
          <RoomAudioRenderer />
          <StartAudioButton room={room} t={t} />
        </RoomContext.Provider>
      ) : null}
      {phase === 'ended' ? final(t.endedTitle, false) : null}
      {phase === 'removed' ? final(t.removedTitle, false) : null}
      {phase === 'left' ? final(t.leftTitle, true) : null}
      {phase === 'error' ? final(message || t.errorConnect, true) : null}
    </div>
  );
}

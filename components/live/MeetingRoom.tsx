'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConnectionState, RoomEvent, Track, type LocalTrack, type Participant, type RemoteParticipant } from 'livekit-client';
import { useConnectionState, useIsRecording, useLocalParticipant, useLocalParticipantPermissions, useParticipants, useRoomContext, useRoomInfo } from '@livekit/components-react';
import { BarChart3, Circle, ClipboardList, Hand, LayoutGrid, LogOut, Maximize, MessageSquare, Mic, MicOff, MonitorUp, MoreHorizontal, PenLine, Play, PhoneOff, Smile, Split, Users, Video, VideoOff, Pause, Square } from 'lucide-react';
import { api, type LiveJoin } from '@/src/lib/api';
import Stage from './Stage';
import Whiteboard from './Whiteboard';
import { AttendancePanel, BreakoutsPanel, ChatPanel, PanelShell, ParticipantsPanel, PollsPanel, type ChatEntry } from './panels';
import { REACTIONS, TOPIC, decode, encode, formatClock, participantMeta, roomMeta, type ChatMessage, type HandMessage, type ReactionMessage, type RefreshMessage } from './protocol';
import type { LiveText } from './text';

type Panel = 'chat' | 'participants' | 'polls' | 'breakouts' | 'attendance' | null;

interface FloatingReaction { id: number; emoji: string; name: string; left: number }

/** The browser's answer, in words a teacher can act on. */
function deviceError(error: unknown, t: LiveText): string {
  const name = (error as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return t.errorDevicesDenied;
  if (name === 'NotReadableError' || name === 'AbortError') return t.errorDevicesBusy;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return t.errorDevicesMissing;
  return name ? `${t.errorDevices} (${name})` : t.errorDevices;
}

export default function MeetingRoom({ roomId, join, t, onLeave, onEndForAll, onMoveBreakout }: {
  roomId: number | string;
  join: LiveJoin;
  t: LiveText;
  onLeave: () => void;
  onEndForAll: () => void;
  onMoveBreakout: (n: number | null) => void;
}) {
  const room = useRoomContext();
  const host = join.role === 'host';
  const connection = useConnectionState();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const permissions = useLocalParticipantPermissions();
  const participants = useParticipants();
  const roomRecording = useIsRecording();
  /**
   * The recorder takes a minute or two to start, and a moment to stop, so the
   * button follows what was asked as well as what LiveKit reports.
   */
  const [recAsk, setRecAsk] = useState<'start' | 'stop' | 'pause' | null>(null);
  useEffect(() => {
    if (recAsk === 'start' && roomRecording) setRecAsk(null);
    if ((recAsk === 'stop' || recAsk === 'pause') && !roomRecording) setRecAsk(null);
  }, [recAsk, roomRecording]);
  useEffect(() => {
    if (!recAsk) return;
    const id = window.setTimeout(() => setRecAsk(null), 240000);
    return () => window.clearTimeout(id);
  }, [recAsk]);
  const recording = recAsk === 'start' || (roomRecording && recAsk !== 'stop' && recAsk !== 'pause');
  const { metadata } = useRoomInfo();
  const meta = roomMeta(metadata, { chat: join.enable_chat, waiting_room: !!join.waiting_room, started: !!join.started });
  const recordPaused = !!meta.recording_paused && !recording;
  const myMeta = participantMeta(localParticipant);
  const waiting = !host && myMeta.waiting;
  const canTalk = host || !!permissions?.canPublish;

  const [panel, setPanel] = useState<Panel>(null);
  const [view, setView] = useState<'speaker' | 'gallery'>('speaker');
  const [board, setBoard] = useState(false);
  const [hands, setHands] = useState<Set<string>>(new Set());
  const [myHand, setMyHand] = useState(false);
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [unread, setUnread] = useState(0);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [showReactions, setShowReactions] = useState(false);
  /** Phones: the less used buttons live in a sheet behind "more". */
  const [showMore, setShowMore] = useState(false);
  /** The last chat messages, shown over the video while the chat is closed. */
  const [bubbles, setBubbles] = useState<ChatEntry[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pollVersion, setPollVersion] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(meta.started);
  const panelRef = useRef<Panel>(null);
  panelRef.current = panel;

  useEffect(() => setStarted(meta.started), [meta.started]);

  const flash = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((current) => (current === text ? null : current)), 4000);
  }, []);

  const send = useCallback((topic: string, value: unknown, to?: string[]) => {
    void localParticipant.publishData(encode(value), { reliable: true, topic, destinationIdentities: to });
  }, [localParticipant]);

  const isHostParticipant = (p?: Participant) => !!p && participantMeta(p).role === 'host';

  // Messages from the others.
  useEffect(() => {
    const onData = (payload: Uint8Array, from?: RemoteParticipant, _kind?: unknown, topic?: string) => {
      if (!from) return;
      if (topic === TOPIC.chat) {
        const msg = decode<ChatMessage>(payload);
        if (!msg?.text) return;
        // With chat off only the teacher's messages are shown, whoever sent them.
        if (!roomMeta(room.metadata, { chat: join.enable_chat }).chat && !isHostParticipant(from)) return;
        setChat((c) => [...c.slice(-199), { id: msg.id, from: from.identity, name: from.name || from.identity, text: String(msg.text).slice(0, 1000), ts: msg.ts, mine: false, host: isHostParticipant(from) }]);
        if (panelRef.current !== 'chat') {
          setUnread((n) => n + 1);
          const entry = { id: msg.id, from: from.identity, name: from.name || from.identity, text: String(msg.text).slice(0, 160), ts: msg.ts, mine: false, host: isHostParticipant(from) };
          setBubbles((b) => [...b.slice(-2), entry]);
          window.setTimeout(() => setBubbles((b) => b.filter((x) => x.id !== entry.id)), 6000);
        }
      } else if (topic === TOPIC.hand) {
        const msg = decode<HandMessage & { target?: string }>(payload);
        if (!msg) return;
        const who = msg.target && isHostParticipant(from) ? msg.target : from.identity;
        setHands((h) => { const next = new Set(h); if (msg.raised) next.add(who); else next.delete(who); return next; });
        if (who === localParticipant.identity && !msg.raised) setMyHand(false);
        if (msg.raised && host) flash(`✋ ${from.name} ${t.handRaisedBy}`);
      } else if (topic === TOPIC.reaction) {
        const msg = decode<ReactionMessage>(payload);
        if (!msg || !REACTIONS.includes(msg.emoji as never)) return;
        const id = Date.now() + Math.random();
        setReactions((r) => [...r.slice(-20), { id, emoji: msg.emoji, name: from.name || '', left: 10 + Math.random() * 70 }]);
        window.setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 4000);
      } else if (topic === TOPIC.refresh && isHostParticipant(from)) {
        const msg = decode<RefreshMessage>(payload);
        if (msg?.what === 'polls') { setPollVersion((v) => v + 1); if (!host) setPanel('polls'); }
      }
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => { room.off(RoomEvent.DataReceived, onData); };
  }, [room, host, join.enable_chat, localParticipant, flash, t]);

  // A student allowed to talk / sent back to listening.
  const prevTalk = useRef(canTalk);
  useEffect(() => {
    if (host || prevTalk.current === canTalk) return;
    prevTalk.current = canTalk;
    if (canTalk) { flash(t.speakAllowed); setMyHand(false); send(TOPIC.hand, { raised: false }); } else flash(t.speakRevoked);
  }, [canTalk, host, flash, send, t]);

  // Students follow the side room the teacher put them in.
  useEffect(() => {
    if (host || waiting) return;
    const mine = meta.breakouts.find((b) => b.user_ids.includes(localParticipant.identity));
    if (mine && join.breakout !== mine.number) onMoveBreakout(mine.number);
  }, [meta.breakouts, host, waiting, join.breakout, localParticipant.identity, onMoveBreakout]);

  // Session clock.
  useEffect(() => {
    const begin = Date.now();
    const id = window.setInterval(() => setElapsed((Date.now() - begin) / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Turning the mic / camera back on: if the browser refuses the old track
  // (Safari on iPad ends it while it is off), drop it and ask for a new one,
  // and say exactly what the browser answered if that fails too.
  const setDevice = async (source: Track.Source.Microphone | Track.Source.Camera, on: boolean) => {
    const apply = () => (source === Track.Source.Microphone ? localParticipant.setMicrophoneEnabled(on) : localParticipant.setCameraEnabled(on));
    try { await apply(); return; } catch (first) {
      if (!on) { flash(deviceError(first, t)); return; }
    }
    const stale = localParticipant.getTrackPublication(source)?.track;
    if (stale) await localParticipant.unpublishTrack(stale as LocalTrack, true).catch(() => undefined);
    try { await apply(); } catch (second) { flash(deviceError(second, t)); }
  };
  const toggleMic = () => canTalk && void setDevice(Track.Source.Microphone, !isMicrophoneEnabled);
  const toggleCam = () => canTalk && void setDevice(Track.Source.Camera, !isCameraEnabled);
  const toggleShare = async () => {
    if (board) setBoard(false);
    // iPad / iPhone browsers and Android tablets cannot share their screen at all (no getDisplayMedia).
    if (!isScreenShareEnabled && typeof navigator !== 'undefined' && !navigator.mediaDevices?.getDisplayMedia) {
      flash(t.shareUnsupported);
      return;
    }
    try { await localParticipant.setScreenShareEnabled(!isScreenShareEnabled, { audio: true }); } catch (e) {
      if ((e as Error)?.name !== 'NotAllowedError') flash(t.shareFailed);
    }
  };
  const toggleBoard = async () => {
    if (!board && isScreenShareEnabled) await localParticipant.setScreenShareEnabled(false);
    setBoard(!board);
  };
  const toggleHand = () => {
    const raised = !myHand;
    setMyHand(raised);
    setHands((h) => { const n = new Set(h); if (raised) n.add(localParticipant.identity); else n.delete(localParticipant.identity); return n; });
    send(TOPIC.hand, { raised });
  };
  const react = (emoji: string) => {
    setShowReactions(false);
    send(TOPIC.reaction, { emoji });
    const id = Date.now();
    setReactions((r) => [...r, { id, emoji, name: t.you, left: 10 + Math.random() * 70 }]);
    window.setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 4000);
  };
  const sendChat = (text: string) => {
    const msg: ChatMessage = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text, ts: Date.now() };
    send(TOPIC.chat, msg);
    setChat((c) => [...c.slice(-199), { ...msg, from: localParticipant.identity, name: t.you, mine: true, host }]);
  };
  const lowerHandOf = (identity: string) => {
    setHands((h) => { const n = new Set(h); n.delete(identity); return n; });
    send(TOPIC.hand, { raised: false, target: identity });
  };
  const hostAction = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); } catch (e) { flash(e instanceof Error ? e.message : t.errorConnect); } finally { setBusy(false); }
  };
  const recordingAction = (what: 'start' | 'stop' | 'pause') => {
    setRecAsk(what);
    void hostAction(async () => {
      try {
        await (what === 'start' ? api.liveRooms.recordingStart(roomId) : api.liveRooms.recordingStop(roomId, what === 'pause'));
        flash(what === 'start' ? t.recordStartingHint : what === 'pause' ? t.recordPausedHint : t.recordFinalHint);
      } catch (e) { setRecAsk(null); throw e; }
    });
  };
  const openPanel = (p: Panel) => { setShowMore(false); setShowReactions(false); setPanel(panel === p ? null : p); if (p === 'chat') { setUnread(0); setBubbles([]); } };

  const waitingCount = useMemo(() => participants.filter((p) => participantMeta(p).waiting).length, [participants]);
  const chatAllowed = host || meta.chat;

  if (waiting) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-slate-900 p-6 text-center text-white">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
        <h2 className="text-xl font-bold">{meta.started ? t.waitingTitle : t.notStartedTitle}</h2>
        <p className="text-slate-300">{meta.started ? t.waitingBody : t.notStartedBody}</p>
        <button type="button" onClick={onLeave} className="mt-4 rounded-xl bg-white/10 px-4 py-2 text-sm">{t.leave}</button>
      </div>
    );
  }

  const btn = 'flex shrink-0 flex-col items-center gap-0.5 rounded-xl px-1.5 py-1.5 text-[10px] leading-tight text-slate-200 hover:bg-white/10 disabled:opacity-40 sm:px-3 sm:text-[11px]';
  const active = 'bg-white/15 text-white';
  const closeMore = (fn: () => void) => () => { setShowMore(false); fn(); };

  /** Buttons used less often: in the bar on wide screens, behind "more" on phones. */
  const secondary = (
    <>
      <button type="button" className={`${btn} ${panel === 'polls' ? active : ''}`} onClick={() => openPanel('polls')}><BarChart3 className="h-5 w-5" />{t.polls}</button>
      {host ? (
        <>
          <button type="button" className={`${btn} sm:hidden ${isScreenShareEnabled && !board ? active : ''}`} onClick={closeMore(toggleShare)}><MonitorUp className="h-5 w-5" />{isScreenShareEnabled && !board ? t.stopShare : t.share}</button>
          <button type="button" className={`${btn} sm:hidden ${board ? active : ''}`} onClick={closeMore(toggleBoard)}><PenLine className="h-5 w-5" />{board ? t.closeWhiteboard : t.whiteboard}</button>
          <button type="button" className={`${btn} ${panel === 'breakouts' ? active : ''}`} onClick={() => openPanel('breakouts')}><Split className="h-5 w-5" />{t.breakouts}</button>
          <button type="button" className={`${btn} ${panel === 'attendance' ? active : ''}`} onClick={() => openPanel('attendance')}><ClipboardList className="h-5 w-5" />{t.attendance}</button>
          {recording || recordPaused ? (
            <button type="button" className={`${btn} ${recordPaused ? 'text-amber-300' : ''}`} disabled={busy || !!recAsk}
              onClick={closeMore(() => recordingAction(recordPaused ? 'start' : 'pause'))}>
              {recordPaused ? <Circle className="h-5 w-5" /> : <Pause className={`h-5 w-5 ${recAsk === 'pause' ? 'animate-pulse' : ''}`} />}
              {recAsk === 'pause' ? t.recordPausing : recAsk === 'start' ? t.recordStarting : recordPaused ? t.recordResume : t.recordPause}
            </button>
          ) : null}
          <button type="button" className={`${btn} ${recording ? 'text-red-400' : ''}`} disabled={busy || !!recAsk}
            onClick={closeMore(() => recordingAction(recording || recordPaused ? 'stop' : 'start'))}>
            {recording || recordPaused ? <Square className={`h-5 w-5 fill-red-500 text-red-400 ${recAsk === 'stop' ? 'animate-pulse' : ''}`} /> : <Circle className="h-5 w-5" />}
            {recAsk === 'stop' ? t.recordStopping : recording || recordPaused ? t.recordStop : t.recordStart}
          </button>
          <button type="button" className={btn} disabled={busy} onClick={closeMore(() => hostAction(() => api.liveRooms.settings(roomId, { enable_chat: !meta.chat })))}>
            <MessageSquare className="h-5 w-5" />{meta.chat ? t.chatDisable : t.chatEnable}
          </button>
          <button type="button" className={btn} disabled={busy} onClick={closeMore(() => hostAction(() => api.liveRooms.settings(roomId, { waiting_room: !meta.waiting_room })))}>
            <Users className="h-5 w-5" />{meta.waiting_room ? t.waitingRoomOff : t.waitingRoomOn}
          </button>
        </>
      ) : null}
      <button type="button" className={btn} onClick={closeMore(() => setView(view === 'speaker' ? 'gallery' : 'speaker'))}><LayoutGrid className="h-5 w-5" />{view === 'speaker' ? t.gallery : t.speakerView}</button>
      <button type="button" className={`${btn} hidden sm:flex`} onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}><Maximize className="h-5 w-5" />{t.fullscreen}</button>
    </>
  );

  return (
    <div className="flex h-full w-full flex-col bg-[#0B1220] text-white">
      {/* Top bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold ${started ? 'bg-red-600' : 'bg-slate-600'}`}>
            <span className={`h-1.5 w-1.5 rounded-full bg-white ${started ? 'animate-pulse' : ''}`} />{t.live}
          </span>
          {roomRecording ? <span className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-xs"><Circle className="h-3 w-3 fill-red-500 text-red-500" />{t.recording}</span>
            : host && meta.recording_paused ? <span className="flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-xs text-amber-200"><Pause className="h-3 w-3" />{t.recordPaused}</span> : null}
          <h1 className="truncate text-sm font-bold">{meta.title || ''}{join.breakout ? ` · ${meta.breakouts.find((b) => b.number === join.breakout)?.name ?? `${t.room} ${join.breakout}`}` : ''}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs text-slate-300">
          <span className="font-mono" dir="ltr">{formatClock(elapsed)}</span>
          <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{participants.length}</span>
        </div>
      </div>

      {connection === ConnectionState.Reconnecting ? <div className="shrink-0 bg-amber-500 px-3 py-1.5 text-center text-xs font-bold text-slate-900">{t.reconnecting}</div> : null}
      {host && !started ? (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 bg-blue-700 px-3 py-2 text-sm">
          <span>{t.startHint}</span>
          <button type="button" disabled={busy} onClick={() => hostAction(async () => { await api.liveRooms.start(roomId); setStarted(true); })}
            className="flex items-center gap-1 rounded-lg bg-white px-3 py-1 font-bold text-blue-700"><Play className="h-4 w-4" />{t.start}</button>
        </div>
      ) : null}

      {/* Stage + panel */}
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <Stage view={view} hands={hands} t={t} watermark={host ? null : join.watermark} emptyText={started || host ? t.noVideoYet : `${t.notStartedTitle} — ${t.notStartedBody}`}
            whiteboard={host && board ? <Whiteboard t={t} onError={() => flash(t.whiteboardFailed)} /> : undefined} />
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 h-0">
            {reactions.map((r) => (
              <span key={r.id} className="absolute bottom-0 flex animate-[lkFloat_4s_ease-out_forwards] flex-col items-center" style={{ left: `${r.left}%` }}>
                <span className="text-3xl">{r.emoji}</span>
                {r.name ? <span className="mt-0.5 max-w-[9rem] truncate rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">{r.name}</span> : null}
              </span>
            ))}
          </div>
          {toast ? <div className="absolute inset-x-0 top-3 z-30 mx-auto w-fit max-w-[90%] rounded-xl bg-slate-900/90 px-4 py-2 text-sm shadow-lg">{toast}</div> : null}
          {bubbles.length > 0 && panel !== 'chat' ? (
            <button type="button" onClick={() => openPanel('chat')} className="absolute bottom-3 start-3 z-30 flex max-w-[80%] flex-col items-start gap-1 text-start sm:max-w-sm">
              {bubbles.map((m) => (
                <span key={m.id} className="rounded-2xl bg-black/65 px-3 py-1.5 text-xs text-white shadow backdrop-blur-sm">
                  <b className={m.host ? 'text-amber-300' : 'text-sky-300'}>{m.name}: </b>{m.text}
                </span>
              ))}
            </button>
          ) : null}
        </div>
        {panel ? (
          <div className="absolute inset-x-0 bottom-0 z-40 h-[62%] overflow-hidden rounded-t-2xl shadow-[0_-8px_24px_rgba(0,0,0,.35)] sm:static sm:z-auto sm:h-auto sm:rounded-none sm:shadow-none">
            <PanelShell title={{ chat: t.chat, participants: t.participants, polls: t.polls, breakouts: t.breakouts, attendance: t.attendance }[panel]} onClose={() => setPanel(null)}>
              {panel === 'chat' ? <ChatPanel t={t} messages={chat} canSend={chatAllowed} onSend={sendChat} /> : null}
              {panel === 'participants' ? <ParticipantsPanel t={t} roomId={roomId} host={host} hands={hands} onLowerHand={lowerHandOf} /> : null}
              {panel === 'polls' ? <PollsPanel t={t} roomId={roomId} host={host} version={pollVersion} onChanged={() => send(TOPIC.refresh, { what: 'polls' })} /> : null}
              {panel === 'breakouts' && host ? <BreakoutsPanel t={t} roomId={roomId} open={meta.breakouts} current={join.breakout ?? null}
                onOpened={() => send(TOPIC.refresh, { what: 'breakouts' })} onJoin={onMoveBreakout} /> : null}
              {panel === 'attendance' && host ? <AttendancePanel t={t} roomId={roomId} /> : null}
            </PanelShell>
          </div>
        ) : null}
      </div>

      {/* Controls. Phones: one row of the main buttons, the rest in a sheet behind "more". */}
      <div className="relative shrink-0 border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
        {showReactions ? (
          <div className="absolute inset-x-0 bottom-full z-50 mx-auto mb-2 flex w-fit gap-1 rounded-2xl bg-slate-800 p-2 shadow-lg">
            {REACTIONS.map((e) => <button key={e} type="button" className="rounded-lg p-1 text-2xl hover:bg-white/10" onClick={() => react(e)}>{e}</button>)}
          </div>
        ) : null}
        {showMore ? (
          <div className="absolute inset-x-2 bottom-full z-50 mb-2 grid grid-cols-4 gap-1 rounded-2xl bg-slate-800 p-2 shadow-lg sm:hidden">
            {secondary}
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-1 px-1 py-1.5 sm:overflow-x-auto sm:px-2 sm:py-2">
          <div className={`shrink-0 items-center gap-0.5 sm:gap-1 ${canTalk ? 'flex' : 'hidden sm:flex'}`}>
            <button type="button" className={`${btn} ${!isMicrophoneEnabled && canTalk ? 'text-red-400' : ''}`} disabled={!canTalk} onClick={toggleMic}>
              {isMicrophoneEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}{isMicrophoneEnabled ? t.mute : t.unmute}
            </button>
            <button type="button" className={btn} disabled={!canTalk} onClick={toggleCam}>
              {isCameraEnabled ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}{isCameraEnabled ? t.stopVideo : t.startVideo}
            </button>
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-center gap-0.5 sm:min-w-fit sm:flex-none sm:shrink-0 sm:gap-1">
            {host ? (
              <>
                <button type="button" className={`${btn} hidden sm:flex ${isScreenShareEnabled && !board ? active : ''}`} onClick={toggleShare}><MonitorUp className="h-5 w-5" />{isScreenShareEnabled && !board ? t.stopShare : t.share}</button>
                <button type="button" className={`${btn} hidden sm:flex ${board ? active : ''}`} onClick={toggleBoard}><PenLine className="h-5 w-5" />{board ? t.closeWhiteboard : t.whiteboard}</button>
              </>
            ) : (
              <button type="button" className={`${btn} ${myHand ? 'bg-amber-400 text-slate-900' : ''}`} onClick={toggleHand}><Hand className="h-5 w-5" />{myHand ? t.lowerHand : t.raiseHand}</button>
            )}
            <button type="button" className={`${btn} ${showReactions ? active : ''}`} onClick={() => { setShowMore(false); setShowReactions(!showReactions); }}><Smile className="h-5 w-5" />{t.reactions}</button>
            <button type="button" className={`${btn} relative ${panel === 'chat' ? active : ''}`} onClick={() => openPanel('chat')}>
              <MessageSquare className="h-5 w-5" />{t.chat}
              {unread > 0 ? <span className="absolute -top-0.5 end-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold">{unread > 9 ? '9+' : unread}</span> : null}
            </button>
            <button type="button" className={`${btn} relative ${panel === 'participants' ? active : ''}`} onClick={() => openPanel('participants')}>
              <Users className="h-5 w-5" />{t.participants}
              {host && waitingCount > 0 ? <span className="absolute -top-0.5 end-1 rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-slate-900">{waitingCount}</span> : null}
            </button>
            <div className="hidden sm:contents">{secondary}</div>
            <button type="button" className={`${btn} sm:hidden ${showMore ? active : ''}`} onClick={() => { setShowReactions(false); setShowMore(!showMore); }}><MoreHorizontal className="h-5 w-5" />{t.more}</button>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" className="flex items-center gap-1 rounded-xl bg-white/10 px-2.5 py-2 text-xs font-bold sm:px-3" onClick={onLeave} aria-label={t.leave}><LogOut className="h-4 w-4 rtl:-scale-x-100" /><span className="hidden sm:inline">{t.leave}</span></button>
            {host ? <button type="button" className="flex items-center gap-1 rounded-xl bg-red-600 px-2.5 py-2 text-xs font-bold sm:px-3" aria-label={t.endForAll} onClick={() => { if (window.confirm(t.endConfirm)) onEndForAll(); }}><PhoneOff className="h-4 w-4" /><span className="hidden sm:inline">{t.endForAll}</span></button> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

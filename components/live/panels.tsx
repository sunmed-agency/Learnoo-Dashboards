'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Participant } from 'livekit-client';
import { useParticipants } from '@livekit/components-react';
import { Check, Hand, Mic, MicOff, Plus, Send, UserMinus, UserPlus, X } from 'lucide-react';
import { api, type LiveAttendanceRow, type LivePoll } from '@/src/lib/api';
import { formatClock, initials, participantMeta } from './protocol';
import type { LiveText } from './text';

export function PanelShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80 sm:border-s sm:border-slate-200">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-bold">{title}</h3>
        <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-slate-100" aria-label="close"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}

// ----- Chat -----

export interface ChatEntry { id: string; from: string; name: string; text: string; ts: number; mine: boolean; host: boolean }

export function ChatPanel({ t, messages, canSend, onSend }: { t: LiveText; messages: ChatEntry[]; canSend: boolean; onSend: (text: string) => void }) {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}>
            <span className={`text-[11px] ${m.host ? 'font-bold text-blue-700' : 'text-slate-500'}`}>{m.mine ? t.you : m.name}{m.host && !m.mine ? ` · ${t.host}` : ''}</span>
            <p className={`mt-0.5 max-w-[90%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${m.mine ? 'bg-blue-600 text-white' : m.host ? 'bg-blue-50 text-slate-900' : 'bg-slate-100 text-slate-900'}`}>{m.text}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {canSend ? (
        <form className="flex gap-2 border-t border-slate-200 p-2" onSubmit={(e) => { e.preventDefault(); const v = text.trim(); if (v) { onSend(v.slice(0, 1000)); setText(''); } }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t.typeMessage} className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500" />
          <button type="submit" className="rounded-xl bg-blue-600 px-3 text-white" aria-label={t.send}><Send className="h-4 w-4 rtl:-scale-x-100" /></button>
        </form>
      ) : <p className="border-t border-slate-200 p-3 text-center text-xs text-slate-500">{t.chatOff}</p>}
    </div>
  );
}

// ----- Participants -----

export function ParticipantsPanel({ t, roomId, host, hands, onLowerHand }: {
  t: LiveText; roomId: number | string; host: boolean; hands: Set<string>; onLowerHand: (identity: string) => void;
}) {
  const participants = useParticipants();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    try { await action(); } catch { /* the list refreshes from LiveKit anyway */ } finally { setBusy(null); }
  };
  const waiting = participants.filter((p) => participantMeta(p).waiting);
  const inRoom = participants.filter((p) => !participantMeta(p).waiting).sort((a, b) => {
    const rank = (p: Participant) => (participantMeta(p).role === 'host' ? 0 : hands.has(p.identity) ? 1 : participantMeta(p).can_speak ? 2 : 3);
    return rank(a) - rank(b);
  });

  const row = (p: Participant, waitingRow = false) => {
    const meta = participantMeta(p);
    const student = meta.role !== 'host';
    return (
      <li key={p.identity} className="flex items-center gap-2 px-3 py-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{initials(p.name)}</div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">{p.name || p.identity}{p.isLocal ? ` (${t.you})` : ''}</p>
          <p className="text-[11px] text-slate-500">{meta.role === 'host' ? t.host : hands.has(p.identity) ? t.handUp : meta.can_speak ? t.allowSpeak : ''}</p>
        </div>
        {hands.has(p.identity) ? <Hand className="h-4 w-4 text-amber-500" /> : null}
        {!waitingRow ? (p.isMicrophoneEnabled ? <Mic className="h-4 w-4 text-emerald-600" /> : <MicOff className="h-4 w-4 text-slate-400" />) : null}
        {host && student && !p.isLocal ? (
          <div className="flex gap-1">
            {waitingRow ? (
              <button type="button" disabled={busy === p.identity} onClick={() => run(p.identity, () => api.liveRooms.admit(roomId, p.identity))}
                className="rounded-lg bg-blue-600 px-2 py-1 text-xs font-bold text-white"><UserPlus className="inline h-3.5 w-3.5" /> {t.admit}</button>
            ) : (
              <button type="button" disabled={busy === p.identity} title={meta.can_speak ? t.stopSpeak : t.allowSpeak}
                onClick={() => run(p.identity, async () => { await api.liveRooms.speak(roomId, p.identity, !meta.can_speak); if (!meta.can_speak) onLowerHand(p.identity); })}
                className={`rounded-lg px-2 py-1 text-xs font-bold ${meta.can_speak ? 'bg-slate-200 text-slate-800' : 'bg-emerald-600 text-white'}`}>
                {meta.can_speak ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              </button>
            )}
            <button type="button" disabled={busy === p.identity} title={t.remove}
              onClick={() => { if (window.confirm(t.removeConfirm)) void run(p.identity, () => api.liveRooms.removeParticipant(roomId, p.identity)); }}
              className="rounded-lg bg-red-50 px-2 py-1 text-red-600"><UserMinus className="h-3.5 w-3.5" /></button>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div>
      {host ? (
        <div className="flex gap-2 border-b border-slate-200 p-3">
          <button type="button" onClick={() => run('mute', () => api.liveRooms.muteAll(roomId))} className="flex-1 rounded-lg bg-slate-100 py-2 text-xs font-bold">{t.muteAll}</button>
          {waiting.length ? <button type="button" onClick={() => run('admit', () => api.liveRooms.admitAll(roomId))} className="flex-1 rounded-lg bg-blue-600 py-2 text-xs font-bold text-white">{t.admitAll}</button> : null}
        </div>
      ) : null}
      {host && waiting.length ? (
        <>
          <p className="bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">{t.waitingList} ({waiting.length})</p>
          <ul className="divide-y divide-slate-100">{waiting.map((p) => row(p, true))}</ul>
        </>
      ) : null}
      <p className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">{t.participants} ({inRoom.length})</p>
      <ul className="divide-y divide-slate-100">{inRoom.map((p) => row(p))}</ul>
    </div>
  );
}

// ----- Polls -----

export function PollsPanel({ t, roomId, host, version, onChanged }: { t: LiveText; roomId: number | string; host: boolean; version: number; onChanged: () => void }) {
  const [polls, setPolls] = useState<LivePoll[]>([]);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const load = useCallback(() => { api.liveRooms.polls(roomId).then((r) => setPolls(r.data)).catch(() => undefined); }, [roomId]);
  useEffect(() => {
    load();
    if (!host) return;
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
  }, [load, version, host]);

  const create = async () => {
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || opts.length < 2) return;
    await api.liveRooms.pollCreate(roomId, question.trim(), opts);
    setQuestion(''); setOptions(['', '']); load(); onChanged();
  };

  return (
    <div className="space-y-4 p-3">
      {host ? (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t.pollQuestion} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          {options.map((o, i) => (
            <input key={i} value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`${t.pollOption} ${i + 1}`} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          ))}
          <div className="flex gap-2">
            {options.length < 6 ? <button type="button" onClick={() => setOptions([...options, ''])} className="rounded-lg bg-slate-100 px-3 py-2 text-xs"><Plus className="inline h-3.5 w-3.5" /> {t.addOption}</button> : null}
            <button type="button" onClick={create} className="flex-1 rounded-lg bg-blue-600 py-2 text-xs font-bold text-white">{t.pollStart}</button>
          </div>
        </div>
      ) : null}
      {polls.length === 0 ? <p className="text-center text-sm text-slate-500">{t.pollNone}</p> : null}
      {polls.map((poll) => (
        <div key={poll.id} className="space-y-2 rounded-xl border border-slate-200 p-3">
          <p className="text-sm font-bold">{poll.question}</p>
          {poll.options.map((option, i) => {
            const count = poll.counts?.[i] ?? 0;
            const pct = poll.total ? Math.round((count / poll.total) * 100) : 0;
            const mine = poll.my_answer === i;
            return (
              <button key={i} type="button" disabled={host || !poll.is_open}
                onClick={() => api.liveRooms.pollAnswer(roomId, poll.id, i).then((r) => setPolls((ps) => ps.map((p) => (p.id === poll.id ? r.data : p)))).catch(() => undefined)}
                className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-start text-sm ${mine ? 'border-blue-600 bg-blue-50' : 'border-slate-200'}`}>
                {poll.counts ? <span className="absolute inset-y-0 start-0 bg-blue-100" style={{ width: `${pct}%` }} /> : null}
                <span className="relative flex items-center justify-between gap-2">
                  <span>{mine ? <Check className="me-1 inline h-3.5 w-3.5 text-blue-600" /> : null}{option}</span>
                  {poll.counts ? <span className="text-xs text-slate-600">{count} · {pct}%</span> : null}
                </span>
              </button>
            );
          })}
          {!host && poll.is_open && poll.my_answer !== null ? <p className="text-xs text-slate-500">{t.pollAnswered}. {t.pollWaitResults}</p> : null}
          {host && poll.is_open ? (
            <button type="button" onClick={() => api.liveRooms.pollClose(roomId, poll.id).then(() => { load(); onChanged(); })} className="w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white">{t.pollClose} ({poll.total ?? 0} {t.votes})</button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

// ----- Breakout rooms (host) -----

export function BreakoutsPanel({ t, roomId, open, current, onOpened, onJoin }: {
  t: LiveText; roomId: number | string;
  open: { number: number; name: string; user_ids: string[] }[];
  current: number | null;
  onOpened: () => void;
  onJoin: (n: number | null) => void;
}) {
  const participants = useParticipants();
  const students = useMemo(() => participants.filter((p) => participantMeta(p).role !== 'host' && !participantMeta(p).waiting), [participants]);
  const [count, setCount] = useState(2);
  const [busy, setBusy] = useState(false);

  const openRooms = async () => {
    setBusy(true);
    const rooms = Array.from({ length: count }, (_, i) => ({ name: `${t.room} ${i + 1}`, user_ids: [] as string[] }));
    [...students].sort(() => Math.random() - 0.5).forEach((p, i) => rooms[i % count].user_ids.push(p.identity));
    try { await api.liveRooms.breakoutsOpen(roomId, rooms); onOpened(); } finally { setBusy(false); }
  };
  const closeRooms = async () => {
    setBusy(true);
    try { await api.liveRooms.breakoutsClose(roomId); onOpened(); if (current) onJoin(null); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 p-3">
      {open.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-slate-200 p-3">
          <label className="flex items-center justify-between text-sm">{t.breakoutCount}
            <input type="number" min={2} max={20} value={count} onChange={(e) => setCount(Math.max(2, Math.min(20, Number(e.target.value) || 2)))} className="w-20 rounded-lg border border-slate-300 px-2 py-1" />
          </label>
          <p className="text-xs text-slate-500">{t.breakoutAuto} ({students.length})</p>
          <button type="button" disabled={busy || students.length === 0} onClick={openRooms} className="w-full rounded-lg bg-blue-600 py-2 text-sm font-bold text-white disabled:opacity-50">{t.breakoutOpen}</button>
        </div>
      ) : (
        <>
          <button type="button" onClick={() => onJoin(null)} disabled={current === null} className="w-full rounded-lg border border-slate-300 py-2 text-sm disabled:opacity-50">{t.breakoutMain}</button>
          {open.map((b) => (
            <div key={b.number} className={`rounded-xl border p-3 ${current === b.number ? 'border-blue-600 bg-blue-50' : 'border-slate-200'}`}>
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">{b.name} ({b.user_ids.length})</p>
                <button type="button" disabled={current === b.number} onClick={() => onJoin(b.number)} className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-bold text-white disabled:opacity-50">{t.breakoutJoin}</button>
              </div>
              <p className="mt-1 text-xs text-slate-500">{b.user_ids.map((id) => students.find((s) => s.identity === id)?.name ?? '').filter(Boolean).join('، ')}</p>
            </div>
          ))}
          <button type="button" disabled={busy} onClick={closeRooms} className="w-full rounded-lg bg-slate-900 py-2 text-sm font-bold text-white">{t.breakoutClose}</button>
        </>
      )}
    </div>
  );
}

// ----- Attendance (host) -----

export function AttendancePanel({ t, roomId }: { t: LiveText; roomId: number | string }) {
  const [rows, setRows] = useState<LiveAttendanceRow[]>([]);
  useEffect(() => {
    const load = () => api.liveRooms.attendance(roomId).then((r) => setRows(r.data)).catch(() => undefined);
    load();
    const id = window.setInterval(load, 15000);
    return () => window.clearInterval(id);
  }, [roomId]);
  return (
    <ul className="divide-y divide-slate-100">
      {rows.filter((r) => !r.host).map((r) => (
        <li key={r.user_id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
          <div className="min-w-0">
            <p className="truncate">{r.name}</p>
            <p className="text-[11px] text-slate-500" dir="ltr">{r.phone || r.student_code || ''}</p>
          </div>
          <div className="text-end">
            <p className="font-mono text-xs">{formatClock(r.seconds)}</p>
            <p className={`text-[11px] ${r.in_room ? 'text-emerald-600' : 'text-slate-400'}`}>{r.blocked ? t.remove : r.in_room ? t.inRoom : t.left}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

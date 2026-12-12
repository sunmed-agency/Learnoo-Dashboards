'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import toast from 'react-hot-toast';
import { BookOpen, Disc, Eye, EyeOff, Loader2 } from 'lucide-react';
import api, { type LiveRecording } from '@/src/lib/api';
import type { LiveRoom } from '@/src/types';

const fmtDuration = (seconds: number | null) => {
  if (!seconds) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

/**
 * Staff view of where a live session lives in the curriculum and of its
 * recordings: play each one, and choose which go into the lesson video.
 */
export default function LiveRoomLessonCard({ liveRoom }: { liveRoom: LiveRoom }) {
  const t = useTranslations('liveSessions.lesson');
  const lesson = liveRoom.attributes.lesson ?? null;
  const [recordings, setRecordings] = useState<LiveRecording[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.liveRooms.recordings(liveRoom.id);
      setRecordings(res.data);
    } catch {
      setRecordings([]);
    }
  }, [liveRoom.id]);

  useEffect(() => { void load(); }, [load]);

  // A part still recording finishes on its own: look again now and then.
  const recordingNow = recordings?.some((r) => r.status === 'recording') ?? false;
  useEffect(() => {
    if (!recordingNow) return;
    const id = window.setInterval(() => { void load(); }, 20000);
    return () => window.clearInterval(id);
  }, [recordingNow, load]);

  const toggle = async (rec: LiveRecording) => {
    setBusy(rec.id);
    try {
      await api.liveRooms.recordingPublish(liveRoom.id, rec.id, !rec.published);
      await load();
    } catch {
      toast.error(t('updateError'));
    } finally {
      setBusy(null);
    }
  };

  const shownReady = recordings?.some((r) => r.status === 'ready' && r.published) ?? false;
  const videoState = lesson?.has_video ? 'ready' : shownReady ? 'preparing' : 'none';
  const ready = (recordings ?? []).filter((r) => r.status !== 'failed' || r.duration_seconds);

  return (
    <div className="flex flex-col gap-8">
      <div className="rounded-2xl border border-[#F1F5F9] bg-white p-8 shadow-sm">
        <h2 className="mb-4 flex items-center gap-2 text-[16px] font-bold text-[#1E293B]">
          <BookOpen className="h-5 w-5 text-[#2563EB]" />{t('inCurriculum')}
        </h2>
        {lesson ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="text-[12px] font-bold text-[#94A3B8]">{t('lecture')}</span>
              <span className="text-[14px] font-bold text-[#1E293B]">{lesson.lecture_title || '—'}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[12px] font-bold text-[#94A3B8]">{t('recordings')}</span>
              <span className={`text-[14px] font-bold ${videoState === 'ready' ? 'text-[#166534]' : videoState === 'preparing' ? 'text-[#B45309]' : 'text-[#475569]'}`}>
                {t(`lessonVideo_${videoState}`)}
              </span>
            </div>
          </div>
        ) : <p className="text-[14px] text-[#64748B]">{t('noLesson')}</p>}
      </div>

      <div className="rounded-2xl border border-[#F1F5F9] bg-white p-8 shadow-sm">
        <h2 className="mb-2 flex items-center gap-2 text-[16px] font-bold text-[#1E293B]">
          <Disc className="h-5 w-5 text-[#EF4444]" />{t('recordings')}
        </h2>
        <p className="mb-5 text-[13px] text-[#64748B]">{t('recordingsHint')}</p>
        {recordings === null ? (
          <Loader2 className="h-5 w-5 animate-spin text-[#2563EB]" />
        ) : ready.length === 0 ? (
          <p className="text-[14px] text-[#64748B]">{t('noRecordings')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {ready.map((rec, index) => (
              <li key={rec.id} className="rounded-xl border border-[#E2E8F0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-[13px]">
                    <span className="font-bold text-[#1E293B]">{t('part')} {index + 1}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${rec.status === 'ready' ? 'bg-[#DCFCE7] text-[#166534]' : rec.status === 'recording' ? 'bg-[#FEE2E2] text-[#B91C1C]' : 'bg-[#F1F5F9] text-[#64748B]'}`}>
                      {t(`recStatus_${['recording', 'ready', 'failed'].includes(rec.status) ? rec.status : 'starting'}`)}
                    </span>
                    <span className="font-mono text-[#475569]" dir="ltr">{fmtDuration(rec.duration_seconds)}</span>
                    {rec.started_at ? <span className="text-[#94A3B8]" dir="ltr">{new Date(rec.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> : null}
                    {rec.status === 'ready' ? (
                      <span className={`text-[12px] font-bold ${rec.published ? 'text-[#2563EB]' : 'text-[#94A3B8]'}`}>{rec.published ? t('shown') : t('hidden')}</span>
                    ) : null}
                  </div>
                  {rec.status === 'ready' ? (
                    <div className="flex items-center gap-2">
                      {rec.url ? (
                        <button type="button" onClick={() => setPlaying(playing === rec.id ? null : rec.id)}
                          className="rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-[12px] font-bold text-[#1E293B] hover:bg-[#F8FAFC]">
                          ▶
                        </button>
                      ) : null}
                      <button type="button" disabled={busy === rec.id} onClick={() => toggle(rec)}
                        className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-[12px] font-bold text-[#1E293B] hover:bg-[#F8FAFC] disabled:opacity-50">
                        {busy === rec.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : rec.published ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {rec.published ? t('hide') : t('show')}
                      </button>
                    </div>
                  ) : null}
                </div>
                {playing === rec.id && rec.url ? (
                  <video src={rec.url} controls autoPlay controlsList="nodownload" className="mt-3 w-full rounded-lg bg-black" />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

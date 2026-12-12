'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Radio } from 'lucide-react';
import type { ChapterAttributes } from '@/src/types';

type Live = NonNullable<ChapterAttributes['live']>;

/** Whether a lesson is a live session (it stays one; after the session it plays the recording). */
export function liveOf(chapter: Partial<ChapterAttributes> | undefined): Live | null {
  return chapter?.type === 'live' && chapter.live ? chapter.live : null;
}

/** The little "live" tag on a lesson row in the academic plan. */
export function LiveLessonTag({ chapter }: { chapter: Partial<ChapterAttributes> | undefined }) {
  const t = useTranslations('liveSessions.lesson');
  const live = liveOf(chapter);
  if (!live) return null;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${live.status === 'live' ? 'bg-red-100 text-red-600' : 'bg-rose-50 text-rose-500'}`}>
      <Radio className={`h-3 w-3 ${live.status === 'live' ? 'animate-pulse' : ''}`} />
      {live.status === 'live' ? t('liveNow') : t('liveTag')}
    </span>
  );
}

/** Staff card for a live lesson: when it runs, its recording, join and details. */
export default function LiveLessonInfo({ chapter }: { chapter: Partial<ChapterAttributes> }) {
  const t = useTranslations('liveSessions.lesson');
  const locale = useLocale();
  const base = usePathname()?.startsWith('/doctor') ? '/doctor/live-sessions' : '/live-sessions';
  const live = liveOf(chapter);
  if (!live) return null;
  const when = live.started_at ? new Date(live.started_at).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  const canJoin = live.status === 'live' || live.status === 'upcoming';
  return (
    <div className="space-y-2 rounded-xl border border-red-100 bg-red-50/50 p-3">
      <div className="flex items-center gap-2 text-[12px] font-bold text-red-600">
        <Radio className={`h-4 w-4 ${live.status === 'live' ? 'animate-pulse' : ''}`} />
        {t(`state_${live.status}`)}
      </div>
      <p className="text-[11px] text-slate-600" dir="auto">{when}</p>
      <p className="text-[11px] text-slate-500">{t(`recording_${live.recording}`)}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        {canJoin ? (
          <Link href={`${base}/${live.id}/room`} className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-700">{t('join')}</Link>
        ) : null}
        <Link href={`${base}/${live.id}`} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50">{t('details')}</Link>
      </div>
    </div>
  );
}

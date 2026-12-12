'use client';

import React from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Radio } from 'lucide-react';
import type { ChapterAttributes } from '@/src/types';

type Live = NonNullable<ChapterAttributes['live']>;

/**
 * A lesson that is a live session, in the student's list of lessons: it opens
 * the session (live now or coming), and once the recording is the lesson's
 * video the normal lesson row takes over.
 */
export default function LiveChapterRow({ heading, live }: { heading: string; live: Live }) {
  const t = useTranslations('liveSessions.lesson');
  const locale = useLocale();
  const isLive = live.status === 'live';
  const ended = live.status === 'ended';
  const when = live.started_at
    ? new Date(live.started_at).toLocaleString(locale, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    : '';
  const line = isLive ? t('studentLiveNow') : ended ? (live.recording === 'none' ? t('studentEndedNoRec') : t('studentEnded')) : when;
  const href = `/${locale}/student/live-sessions/${live.id}`;

  const body = (
    <>
      <span className={`flex size-[52px] shrink-0 items-center justify-center rounded-xl sm:size-12 ${isLive ? 'bg-red-600 text-white' : ended ? 'bg-[#F1F5F9] text-[#94A3B8]' : 'bg-red-50 text-red-600'}`}>
        <Radio className={`h-6 w-6 ${isLive ? 'animate-pulse' : ''}`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-base font-bold leading-snug text-[#0F172A] sm:text-lg">{heading}</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${isLive ? 'bg-red-600 text-white' : 'bg-red-50 text-red-600'}`}>{isLive ? t('liveNow') : t('studentLive')}</span>
        </span>
        <span className="mt-1 block text-sm text-[#64748B]" dir="auto">{line}</span>
      </span>
    </>
  );

  return (
    <div className="py-6">
      {ended ? (
        <div className="flex items-center gap-4 sm:gap-6">{body}</div>
      ) : (
        <Link href={href} className="flex items-center gap-4 rounded-xl transition-opacity hover:opacity-90 sm:gap-6">
          {body}
          <span className={`hidden shrink-0 rounded-xl px-4 py-2 text-sm font-bold sm:inline-block ${isLive ? 'bg-red-600 text-white' : 'border border-red-200 text-red-600'}`}>{t('join')}</span>
        </Link>
      )}
    </div>
  );
}

/** On a lesson whose video is a live session's recording. */
export function LiveRecordingTag() {
  const t = useTranslations('liveSessions.lesson');
  return (
    <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 align-middle text-[11px] font-bold text-red-600">
      <Radio className="h-3 w-3" />{t('recordedLive')}
    </span>
  );
}

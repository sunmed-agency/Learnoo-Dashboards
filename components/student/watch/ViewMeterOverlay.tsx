'use client';

import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { CheckCircle2, Eye, RotateCcw, Timer, X } from 'lucide-react';
import type { WatchMeter } from '@/src/hooks/useChapterViewRecording';

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

/** A saved position worth offering to continue from (not the first or last few seconds). */
const RESUME_MIN_SECONDS = 15;

/**
 * Inside the player (fullscreen too): views left, a countdown to the point where this opening's
 * view counts, a notice when it counts, and, when the student stopped past that point last
 * time, a choice between continuing (which counts a view) and starting over.
 */
export default function ViewMeterOverlay({ meter, videoRef }: {
  meter: WatchMeter;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}) {
  const ar = useLocale() === 'ar';
  const tr = (a: string, e: string) => (ar ? a : e);
  const [resumeAsked, setResumeAsked] = useState(false);

  if (!meter.ready || !meter.tracked) return null;

  const duration = meter.duration;
  const resumeAt = meter.resumeSeconds;
  const offerResume = !resumeAsked && !meter.sessionCounted && meter.position < 2 && resumeAt >= RESUME_MIN_SECONDS && (duration === 0 || resumeAt < duration - RESUME_MIN_SECONDS);
  const resumeCounts = meter.threshold > 0 && resumeAt >= meter.threshold;
  const limited = meter.limit > 0;
  const left = Math.max(0, meter.threshold - meter.position);

  const startFrom = (seconds: number) => {
    setResumeAsked(true);
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = seconds;
    void el.play().catch(() => undefined);
  };

  return (
    <>
      {/* Views left + countdown to the point where this opening's view counts */}
      <div dir={ar ? 'rtl' : 'ltr'} className="pointer-events-none absolute start-2 top-2 z-30 flex flex-wrap items-center gap-1.5 sm:start-3 sm:top-3">
        {limited && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-sm sm:text-xs">
            <Eye className="h-3.5 w-3.5" aria-hidden />
            {meter.sessionCounted
              ? tr(`فاضل ${meter.remaining ?? 0} من ${meter.limit} مشاهدات`, `${meter.remaining ?? 0} of ${meter.limit} views left`)
              : tr(`المشاهدات المتبقية: ${meter.remaining ?? 0} من ${meter.limit}`, `Views left: ${meter.remaining ?? 0} of ${meter.limit}`)}
          </span>
        )}
        {meter.sessionCounted ? (
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/85 px-2 py-1 text-[11px] font-semibold text-white sm:text-xs">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />{tr('المشاهدة دي اتحسبت', 'This view is counted')}
          </span>
        ) : meter.threshold > 0 && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-sm sm:text-xs" aria-live="off">
            <Timer className="h-3.5 w-3.5" aria-hidden />
            {tr('تتحسب مشاهدة بعد', 'A view counts in')} <b dir="ltr" className="tabular-nums">{clock(left)}</b>
          </span>
        )}
      </div>

      {/* The view was just counted (a new notice each time) */}
      {meter.countedAt && <CountedNotice key={meter.countedAt} ar={ar} />}

      {/* Continue from where the student stopped, or start over */}
      {offerResume && (
        <div dir={ar ? 'rtl' : 'ltr'} className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="resume-title" className="w-full max-w-sm rounded-2xl bg-white p-5 text-start shadow-xl">
            <h3 id="resume-title" className="text-[15px] font-bold text-[#0F172A]">{tr('تكمّل من حيث وقفت؟', 'Continue where you stopped?')}</h3>
            <p className="mt-1 text-[13px] text-[#475569]">
              {tr('آخر مرة وقفت عند', 'Last time you stopped at')} <b dir="ltr" className="tabular-nums">{clock(resumeAt)}</b>.
            </p>
            {resumeCounts && (
              <p className="mt-3 rounded-xl bg-amber-50 p-3 text-[12px] leading-5 text-amber-800">
                {tr('لو كمّلت من النقطة دي هتتحسب عليك مشاهدة على طول، ولازم تكمّل الدرس للآخر عشان تستفيد بيها. ولو بدأت من الأول هتحافظ على المشاهدة لحد ما توصل لنقطة احتسابها.', 'Continuing from here counts a view right away, so watch to the end to make the most of it. Starting over keeps the view until you reach its point.')}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
              <button type="button" onClick={() => startFrom(resumeAt)} className={`flex-1 rounded-xl px-4 py-2.5 text-[13px] font-semibold ${resumeCounts ? 'border border-amber-300 bg-white text-amber-800 hover:bg-amber-50' : 'bg-[#2137D6] text-white hover:bg-[#1C2EB8]'}`}>
                {resumeCounts ? tr('كمّل من هنا (تتحسب مشاهدة)', 'Continue (counts a view)') : tr('كمّل من هنا', 'Continue')}
              </button>
              <button type="button" onClick={() => startFrom(0)} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-semibold ${resumeCounts ? 'bg-[#2137D6] text-white hover:bg-[#1C2EB8]' : 'border border-[#E2E8F0] text-[#334155] hover:bg-[#F8FAFC]'}`}>
                <RotateCcw className="h-4 w-4" aria-hidden />{tr('ابدأ من الأول', 'Start over')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Shown when this opening's view was just counted; goes away after a while or on close. */
function CountedNotice({ ar }: { ar: boolean }) {
  const tr = (a: string, e: string) => (ar ? a : e);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), 15000);
    return () => window.clearTimeout(timer);
  }, []);
  if (!open) return null;

  return (
    <div dir={ar ? 'rtl' : 'ltr'} role="status" className="absolute inset-x-2 top-12 z-40 mx-auto flex max-w-lg items-start gap-2 rounded-xl bg-emerald-600/95 p-3 text-[12px] leading-5 text-white shadow-lg sm:top-14 sm:text-sm">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="flex-1">
        <b>{tr('اتحسبت مشاهدة.', 'A view was counted.')}</b>{' '}
        {tr('خليك فاتح الدرس وكمّله للآخر عشان تستفيد بيها. لو قفلت، المرة الجاية هتتحسب مشاهدة جديدة.', 'Keep the lesson open and watch to the end to make the most of it. If you close it, next time counts a new view.')}
      </p>
      <button type="button" onClick={() => setOpen(false)} aria-label={tr('إغلاق', 'Close')} className="rounded p-0.5 hover:bg-white/20"><X className="h-4 w-4" /></button>
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { useLocale } from 'next-intl';
import { CheckCircle2, Eye, PlayCircle, RotateCcw, Timer, X } from 'lucide-react';
import type { WatchMeter, WatchMeterActions } from '@/src/hooks/useChapterViewRecording';

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

/** A saved position worth offering to continue from (not the first or last few seconds). */
const RESUME_MIN_SECONDS = 15;

/** Clicks and taps on these layers must not reach the player (which toggles play / pause). */
const keepFromPlayer = {
  onClick: (e: SyntheticEvent) => e.stopPropagation(),
  onDoubleClick: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerDown: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerUp: (e: SyntheticEvent) => e.stopPropagation(),
  onMouseDown: (e: SyntheticEvent) => e.stopPropagation(),
  onMouseUp: (e: SyntheticEvent) => e.stopPropagation(),
  onTouchStart: (e: SyntheticEvent) => e.stopPropagation(),
  onTouchEnd: (e: SyntheticEvent) => e.stopPropagation(),
};

/** A choice over the stopped video: continue and count the view, or start over. */
function ChoiceDialog({ ar, title, body, warning, continueLabel, onContinue, onStartOver, startOverFirst }: {
  ar: boolean; title: string; body?: React.ReactNode; warning: string; continueLabel: string;
  onContinue: () => void; onStartOver: () => void; startOverFirst: boolean;
}) {
  const tr = (a: string, e: string) => (ar ? a : e);
  const primary = 'bg-[#2137D6] text-white hover:bg-[#1C2EB8]';
  const secondary = 'border border-amber-300 bg-white text-amber-800 hover:bg-amber-50';

  return (
    <div dir={ar ? 'rtl' : 'ltr'} className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4" {...keepFromPlayer}>
      <div role="dialog" aria-modal="true" aria-labelledby="view-choice-title" className="w-full max-w-sm rounded-2xl bg-white p-5 text-start shadow-xl">
        <h3 id="view-choice-title" className="text-[15px] font-bold text-[#0F172A]">{title}</h3>
        {body && <p className="mt-1 text-[13px] text-[#475569]">{body}</p>}
        {warning && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-[12px] leading-5 text-amber-800">{warning}</p>}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
          <button type="button" onClick={onContinue} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-semibold ${startOverFirst ? secondary : primary}`}>
            <PlayCircle className="h-4 w-4" aria-hidden />{continueLabel}
          </button>
          <button type="button" onClick={onStartOver} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-semibold ${startOverFirst ? primary : 'border border-[#E2E8F0] text-[#334155] hover:bg-[#F8FAFC]'}`}>
            <RotateCcw className="h-4 w-4" aria-hidden />{tr('ابدأ من الأول', 'Start over')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Inside the player (fullscreen too): views left and a countdown to the point where this
 * opening's view counts. At the point the video stops and asks: continue (the view counts) or
 * start over. A notice confirms the counted view. When the student stopped past the point last
 * time, opening the lesson asks the same before resuming.
 */
export default function ViewMeterOverlay({ meter, videoRef }: {
  meter: WatchMeter & WatchMeterActions;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}) {
  const ar = useLocale() === 'ar';
  const tr = (a: string, e: string) => (ar ? a : e);
  const [resumeAsked, setResumeAsked] = useState(false);

  if (!meter.ready || !meter.tracked) return null;

  const duration = meter.duration;
  const resumeAt = meter.resumeSeconds;
  const offerResume = !resumeAsked && !meter.sessionCounted && !meter.atPoint && meter.position < 2 && resumeAt >= RESUME_MIN_SECONDS && (duration === 0 || resumeAt < duration - RESUME_MIN_SECONDS);
  // Reopened soon on the same device: the opening carries on, so continuing counts nothing new.
  const resumeCounts = !meter.carriesOn && meter.threshold > 0 && resumeAt >= meter.threshold;
  const limited = meter.limit > 0;
  const left = Math.max(0, meter.threshold - meter.position);
  const lastView = limited && (meter.remaining ?? 0) <= 1;
  const lastMinute = !meter.sessionCounted && meter.threshold > 0 && left <= 60 && !meter.atPoint;

  const resume = (seconds: number) => {
    setResumeAsked(true);
    if (seconds > 0 && resumeCounts) meter.allowCount();
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = seconds;
    void el.play().catch(() => undefined);
  };

  return (
    <>
      {/* Views left + countdown, on the left: shown with the player controls (hover / touch), and always in the last minute */}
      <div dir={ar ? 'rtl' : 'ltr'} className={`pointer-events-none absolute left-2 top-2 z-30 flex flex-wrap items-center justify-start gap-1.5 transition-opacity duration-300 sm:left-3 sm:top-3 ${lastMinute ? 'opacity-100' : 'opacity-0 group-data-[controls=on]/view:opacity-100'}`}>
        {limited && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-sm sm:text-xs">
            <Eye className="h-3.5 w-3.5" aria-hidden />
            {tr(`المشاهدات المتبقية: ${meter.remaining ?? 0} من ${meter.limit}`, `Views left: ${meter.remaining ?? 0} of ${meter.limit}`)}
          </span>
        )}
        {meter.sessionCounted ? (
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/85 px-2 py-1 text-[11px] font-semibold text-white sm:text-xs">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />{tr('المشاهدة دي اتحسبت', 'This view is counted')}
          </span>
        ) : meter.threshold > 0 && (
          <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-sm sm:text-xs ${lastMinute ? 'bg-amber-600/90' : 'bg-black/60'}`} aria-live="off">
            <Timer className="h-3.5 w-3.5" aria-hidden />
            {tr('تتحسب مشاهدة بعد', 'A view counts in')} <b dir="ltr" className="tabular-nums">{clock(left)}</b>
          </span>
        )}
      </div>

      {/* The view was just counted (a new notice each time) */}
      {meter.countedAt && <CountedNotice key={meter.countedAt} ar={ar} />}

      {/* Reached the point while watching or seeking: stopped, waiting for the choice */}
      {meter.atPoint && (
        <ChoiceDialog
          ar={ar}
          title={tr('وصلت لنقطة احتساب المشاهدة', 'You reached the point where the view counts')}
          warning={lastView
            ? tr('لو كمّلت هتتحسب عليك آخر مشاهدة للدرس ده، فكمّله للآخر عشان تستفيد بيها. ولو بدأت من الأول مش هتتحسب. ولو قفلت قبل ما تتفرج 5 دقايق بعدها، المشاهدة بترجعلك لوحدها.', 'Continuing counts your last view of this lesson, so watch to the end. Starting over does not count it. If you close it before watching 5 more minutes, the view comes back to you automatically.')
            : tr('لو كمّلت هتتحسب عليك مشاهدة، فكمّل الدرس للآخر عشان تستفيد بيها. ولو بدأت من الأول مش هتتحسب. ولو قفلت قبل ما تتفرج 5 دقايق بعدها، المشاهدة بترجعلك لوحدها.', 'Continuing counts a view, so watch to the end to make the most of it. Starting over does not count it. If you close it before watching 5 more minutes, the view comes back to you automatically.')}
          continueLabel={tr('كمّل (تتحسب مشاهدة)', 'Continue (counts a view)')}
          onContinue={meter.continueAndCount}
          onStartOver={meter.startOver}
          startOverFirst={false}
        />
      )}

      {/* Continue from where the student stopped, or start over */}
      {offerResume && (
        <ChoiceDialog
          ar={ar}
          title={tr('تكمّل من حيث وقفت؟', 'Continue where you stopped?')}
          body={<>{tr('آخر مرة وقفت عند', 'Last time you stopped at')} <b dir="ltr" className="tabular-nums">{clock(resumeAt)}</b>.</>}
          warning={resumeCounts ? tr('لو كمّلت من النقطة دي هتتحسب عليك مشاهدة على طول، ولازم تكمّل الدرس للآخر عشان تستفيد بيها. ولو بدأت من الأول هتحافظ على المشاهدة لحد ما توصل لنقطة احتسابها. ولو قفلت قبل ما تتفرج 5 دقايق بعدها، المشاهدة بترجعلك لوحدها.', 'Continuing from here counts a view right away, so watch to the end to make the most of it. Starting over keeps the view until you reach its point. If you close it before watching 5 more minutes, the view comes back to you automatically.') : ''}
          continueLabel={resumeCounts ? tr('كمّل من هنا (تتحسب مشاهدة)', 'Continue (counts a view)') : tr('كمّل من هنا', 'Continue')}
          onContinue={() => resume(resumeAt)}
          onStartOver={() => resume(0)}
          startOverFirst={resumeCounts}
        />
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
    <div dir={ar ? 'rtl' : 'ltr'} role="status" {...keepFromPlayer} onClick={(e) => { e.stopPropagation(); setOpen(false); }} title={tr('اضغط للإغلاق', 'Click to close')} className="pointer-events-auto absolute inset-x-2 top-12 z-40 mx-auto flex max-w-lg cursor-pointer items-start gap-2 rounded-xl bg-emerald-600/95 p-3 text-[12px] leading-5 text-white shadow-lg sm:top-14 sm:text-sm">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="flex-1">
        <b>{tr('اتحسبت مشاهدة.', 'A view was counted.')}</b>{' '}
        {tr('خليك فاتح الدرس وكمّله للآخر عشان تستفيد بيها. لو قفلته وفتحته تاني من نفس الجهاز خلال 10 دقايق بتكمّل نفس المشاهدة، ولو قفلت قبل ما تتفرج 5 دقايق بعدها بترجعلك.', 'Keep the lesson open and watch to the end to make the most of it. Reopening it on the same device within 10 minutes carries on this view, and closing it before watching 5 more minutes gives the view back.')}
      </p>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(false); }} aria-label={tr('إغلاق', 'Close')} title={tr('إغلاق', 'Close')}
        className="grid size-7 shrink-0 place-items-center rounded-full bg-white/25 text-white ring-1 ring-white/60 transition hover:bg-white hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
        <X className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}

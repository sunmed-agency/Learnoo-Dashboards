'use client';

import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { videoSettingsApi } from '@/src/lib/api';

/** "74:57" / "1:05:30" / "45" (minutes) → seconds. */
export function durationToSeconds(value: unknown): number | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text) * 60);
  const parts = text.split(':').map((p) => Number(p));
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !Number.isFinite(p))) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

let cachedPercent: Promise<number> | null = null;
/** The owner's automatic view percentage (read once per page load). */
function loadPercent(): Promise<number> {
  cachedPercent ??= videoSettingsApi.get()
    .then((d) => (d?.view_percent && d.view_percent > 0 ? d.view_percent : 50))
    .catch(() => { cachedPercent = null; return 50; });
  return cachedPercent;
}

/** The automatic view point for a lesson of this length, as the field shows it. */
export function useAutoViewMinute(duration: unknown): { percent: number | null; text: string } {
  const ar = useLocale() === 'ar';
  const [percent, setPercent] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    void loadPercent().then((p) => { if (active) setPercent(p); });
    return () => { active = false; };
  }, []);

  if (percent === null) return { percent, text: ar ? 'تلقائي' : 'Automatic' };
  const seconds = durationToSeconds(duration);
  if (!seconds) return { percent, text: ar ? `تلقائي: ${percent}% من مدة الفيديو` : `Automatic: ${percent}% of the video` };
  const at = clock(Math.ceil((seconds * percent) / 100));
  return { percent, text: ar ? `تلقائي: عند ${at} (${percent}% من مدة الفيديو)` : `Automatic: at ${at} (${percent}% of the video)` };
}

/**
 * Under the lesson's view-minute field: what happens when it is left empty (the owner's percentage
 * of the video's length), so an empty field never looks like "no view counting".
 */
export default function AutoViewMinute({ duration, value }: { duration: unknown; value: unknown }) {
  const ar = useLocale() === 'ar';
  const { text } = useAutoViewMinute(duration);
  const own = Number(value) > 0;

  return (
    <p className={`mt-1.5 text-[12px] font-medium ${own ? 'text-[#6B7280]' : 'text-[#2137D6]'}`}>
      {own
        ? (ar ? `المشاهدة هتتحسب عند الدقيقة ${Number(value)}. امسح الرقم عشان ترجع للتلقائي.` : `The view counts at minute ${Number(value)}. Clear it to go back to automatic.`)
        : (ar ? `المشاهدة هتتحسب ${text.replace(/^تلقائي: ?/, 'تلقائي ')}` : `The view counts ${text.replace(/^Automatic: ?/, 'automatically ')}`)}
    </p>
  );
}

/** The lesson's view-minute input: when empty it shows the automatic point inside it and below it. */
export function ViewMinuteInput({ value, onChange, duration, className }: {
  value: number | string | null | undefined;
  onChange: (minutes: number | null) => void;
  duration: unknown;
  className?: string;
}) {
  const { text } = useAutoViewMinute(duration);
  return (
    <>
      <input
        type="number"
        min="1"
        step="1"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value ? parseInt(e.target.value, 10) : null)}
        className={className}
        placeholder={text}
      />
      <AutoViewMinute duration={duration} value={value} />
    </>
  );
}

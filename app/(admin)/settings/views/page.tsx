'use client';

import React, { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import toast, { Toaster } from 'react-hot-toast';
import { Eye, Loader2 } from 'lucide-react';
import SettingsPageHeader from '@/components/settings/SettingsPageHeader';
import { useCurrentUser } from '@/src/hooks/useAuth';
import { getApiErrorMessage, viewSettingsApi } from '@/src/lib/api';

const EXAMPLES = [20, 45, 90];

const clock = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

/** Owner only: the share of a lesson's video a student must reach for a view to count. */
export default function ViewRuleSettingsPage() {
  const ar = useLocale() === 'ar';
  const { role } = useCurrentUser();
  const owner = role === 'Super Admin';
  const [percent, setPercent] = useState('');
  const [saved, setSaved] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!owner) return;
    let active = true;
    viewSettingsApi.get()
      .then((d) => { if (active) { setPercent(String(d.view_percent)); setSaved(d.view_percent); } })
      .catch(() => { if (active) toast.error(ar ? 'تعذر تحميل الإعداد' : 'Could not load the setting'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [owner, ar]);

  if (role && !owner) return <p className="p-8 text-center text-sm text-[#64748B]">{ar ? 'الإعداد ده للمالك بس.' : 'This setting is for the owner only.'}</p>;

  const value = Number(percent);
  const valid = Number.isInteger(value) && value >= 1 && value <= 100;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setSaving(true);
    try {
      const d = await viewSettingsApi.update(value);
      setSaved(d.view_percent);
      toast.success(ar ? 'اتحفظت النسبة، وبتتطبّق على كل الدروس من دلوقتي' : 'Saved; it applies to every lesson from now on');
    } catch (err) {
      toast.error(getApiErrorMessage(err, ar ? 'تعذر الحفظ' : 'Could not save'));
    } finally { setSaving(false); }
  };

  return (
    <div className="flex h-full flex-col">
      <Toaster position="top-center" />
      <SettingsPageHeader
        title={ar ? 'حساب المشاهدات' : 'View counting'}
        description={ar
          ? 'المشاهدة بتتحسب على الطالب أول ما يوصل للنسبة دي من مدة الفيديو، سواء اتفرج أو قدّم بإيده. قبلها مفيش حاجة بتتحسب مهما رجع وقدّم. كل مرة يفتح فيها الدرس بتتحسب مرة واحدة بس. ولو المدرس أو الأدمن كتب دقيقة احتساب للدرس في المخطط الأكاديمي، بتتحسب عندها هي بدل النسبة.'
          : 'A view counts as soon as the student reaches this share of the video, whether by watching or seeking. Before it nothing counts, however often they go back and forth. Each opening of a lesson counts once at most. When a teacher or admin writes a view minute for a lesson in the academic plan, that minute is used instead.'}
      />

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" />{ar ? 'جارٍ التحميل...' : 'Loading...'}</p>
      ) : (
        <form onSubmit={save} className="max-w-xl space-y-5 rounded-2xl border border-[#EEEEEE] bg-white p-6">
          <div className="grid gap-1.5">
            <label htmlFor="view-percent" className="text-[13px] font-medium text-[#4B5563]">{ar ? 'نسبة احتساب المشاهدة من مدة الفيديو' : 'Share of the video that counts a view'}</label>
            <div className="relative w-40">
              <input id="view-percent" type="number" min={1} max={100} step={1} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)}
                className="w-full rounded-xl border border-[#EEEEEE] py-2.5 pe-9 ps-3 text-[15px] font-semibold focus:border-[#2137D6] focus:outline-none focus:ring-2 focus:ring-[#2137D6]/20" />
              <span className="pointer-events-none absolute end-3 top-2.5 text-[#94A3B8]">%</span>
            </div>
            {!valid && percent !== '' && <p role="alert" className="text-[13px] text-red-600">{ar ? 'اكتب رقم من 1 لـ 100.' : 'Enter a number from 1 to 100.'}</p>}
          </div>

          {valid && (
            <div className="rounded-xl bg-[#F4F5FD] p-4">
              <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-[#1F33C4]"><Eye className="h-4 w-4" />{ar ? 'مثال:' : 'For example:'}</p>
              <ul className="space-y-1 text-[13px] text-[#374151]">
                {EXAMPLES.map((minutes) => (
                  <li key={minutes}>
                    {ar ? `درس ${minutes} دقيقة ← المشاهدة بتتحسب عند ` : `A ${minutes}-minute lesson → the view counts at `}
                    <b dir="ltr">{clock(Math.ceil(minutes * 60 * value / 100))}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center gap-3">
            <button type="submit" disabled={!valid || saving || value === saved} className="inline-flex items-center gap-2 rounded-xl bg-[#2137D6] px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-[#1C2EB8] disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}{ar ? 'حفظ' : 'Save'}
            </button>
            {saved !== null && <span className="text-[13px] text-[#6B7280]">{ar ? `المطبّق دلوقتي: ${saved}%` : `In use now: ${saved}%`}</span>}
          </div>
        </form>
      )}
    </div>
  );
}

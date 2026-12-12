'use client';

import React, { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import toast, { Toaster } from 'react-hot-toast';
import { Loader2, Radio } from 'lucide-react';
import SettingsPageHeader from '@/components/settings/SettingsPageHeader';
import { useCurrentUser } from '@/src/hooks/useAuth';
import { getApiErrorMessage, liveSettingsApi } from '@/src/lib/api';

/** Owner only: how many live sessions may run at the same time. */
export default function LiveLimitSettingsPage() {
  const ar = useLocale() === 'ar';
  const { role } = useCurrentUser();
  const owner = role === 'Super Admin';
  const [limit, setLimit] = useState('');
  const [saved, setSaved] = useState<number | null>(null);
  const [fallback, setFallback] = useState(3);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!owner) return;
    let active = true;
    liveSettingsApi.get()
      .then((d) => { if (active) { setLimit(String(d.live_limit)); setSaved(d.live_limit); setFallback(d.default); } })
      .catch(() => { if (active) toast.error(ar ? 'تعذر تحميل الإعداد' : 'Could not load the setting'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [owner, ar]);

  if (role && !owner) return <p className="p-8 text-center text-sm text-[#64748B]">{ar ? 'الإعداد ده للمالك بس.' : 'This setting is for the owner only.'}</p>;

  const value = Number(limit);
  const valid = Number.isInteger(value) && value >= 1 && value <= 50;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setSaving(true);
    try {
      const d = await liveSettingsApi.update(value);
      setSaved(d.live_limit);
      toast.success(ar ? 'اتحفظ الحد، وبيتطبّق على أي بث يتعمل أو يتعدّل من دلوقتي' : 'Saved; it applies to every session scheduled or changed from now on');
    } catch (err) {
      toast.error(getApiErrorMessage(err, ar ? 'تعذر الحفظ' : 'Could not save'));
    } finally { setSaving(false); }
  };

  return (
    <div className="flex h-full flex-col">
      <Toaster position="top-center" />
      <SettingsPageHeader
        title={ar ? 'البث المباشر في نفس الوقت' : 'Live sessions at once'}
        description={ar
          ? 'أقصى عدد بث مباشر ممكن يكون شغال في نفس الوقت. لو حد حاول يعمل بث أو يغيّر ميعاده في وقت فيه العدد ده خلاص، المنصة هترفض وتقوله يغيّر الميعاد. ده بيحافظ على جودة البث. البث المسودة مش بيتحسب، والبث اللي اتقفل مش بيتحسب.'
          : 'The most live sessions that may run at the same time. Scheduling or moving a session into a time that already has this many is refused, with a note to pick another time. This keeps streams at their quality. Drafts and ended sessions do not count.'}
      />

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" />{ar ? 'جارٍ التحميل...' : 'Loading...'}</p>
      ) : (
        <form onSubmit={save} className="max-w-xl space-y-5 rounded-2xl border border-[#EEEEEE] bg-white p-6">
          <div className="grid gap-1.5">
            <label htmlFor="live-limit" className="text-[13px] font-medium text-[#4B5563]">{ar ? 'أقصى عدد بث في نفس الوقت' : 'Most sessions at the same time'}</label>
            <input id="live-limit" type="number" min={1} max={50} step={1} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)}
              className="w-40 rounded-xl border border-[#EEEEEE] px-3 py-2.5 text-[15px] font-semibold focus:border-[#2137D6] focus:outline-none focus:ring-2 focus:ring-[#2137D6]/20" />
            {!valid && limit !== '' && <p role="alert" className="text-[13px] text-red-600">{ar ? 'اكتب رقم من 1 لـ 50.' : 'Enter a number from 1 to 50.'}</p>}
            <p className="text-[12px] text-[#6B7280]">{ar ? `الافتراضي ${fallback}.` : `Default: ${fallback}.`}</p>
          </div>

          {valid && (
            <div className="flex items-start gap-2 rounded-xl bg-[#F4F5FD] p-4 text-[13px] text-[#374151]">
              <Radio className="mt-0.5 h-4 w-4 shrink-0 text-[#1F33C4]" />
              {ar
                ? `مثال: لو فيه ${value} بث من 10 لـ 12، أي بث جديد بيبدأ قبل 12 هيترفض، وأي بث بيبدأ من 12 أو بعدها هيتقبل.`
                : `For example: with ${value} sessions from 10 to 12, a new one starting before 12 is refused; one starting at 12 or later is accepted.`}
            </div>
          )}

          <div className="flex items-center gap-3">
            <button type="submit" disabled={!valid || saving || value === saved} className="inline-flex items-center gap-2 rounded-xl bg-[#2137D6] px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-[#1C2EB8] disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}{ar ? 'حفظ' : 'Save'}
            </button>
            {saved !== null && <span className="text-[13px] text-[#6B7280]">{ar ? `المطبّق دلوقتي: ${saved}` : `In use now: ${saved}`}</span>}
          </div>
        </form>
      )}
    </div>
  );
}

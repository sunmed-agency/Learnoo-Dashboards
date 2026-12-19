'use client';

import React, { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import toast, { Toaster } from 'react-hot-toast';
import { FlaskConical, Loader2, Plus, X } from 'lucide-react';
import SettingsPageHeader from '@/components/settings/SettingsPageHeader';
import { useCurrentUser } from '@/src/hooks/useAuth';
import { getApiErrorMessage, testAccountsApi, type TestAccount } from '@/src/lib/api';

/** Owner only: student numbers that have everything open (for trying the app and the website). */
export default function TestAccountsSettingsPage() {
  const ar = useLocale() === 'ar';
  const { role } = useCurrentUser();
  const owner = role === 'Super Admin';
  const [saved, setSaved] = useState<TestAccount[]>([]);
  const [phones, setPhones] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = (list: TestAccount[]) => { setSaved(list); setPhones(list.map((a) => a.phone)); };

  useEffect(() => {
    if (!owner) return;
    let active = true;
    testAccountsApi.list()
      .then((d) => { if (active) load(d.data); })
      .catch(() => { if (active) toast.error(ar ? 'تعذر تحميل الإعداد' : 'Could not load the setting'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [owner, ar]);

  if (role && !owner) return <p className="p-8 text-center text-sm text-[#64748B]">{ar ? 'الإعداد ده للمالك بس.' : 'This setting is for the owner only.'}</p>;

  const clean = (value: string) => value.replace(/[^\d+]/g, '');
  const add = () => {
    const phone = clean(draft);
    if (!phone) return;
    if (!phones.includes(phone)) setPhones([...phones, phone]);
    setDraft('');
  };
  const changed = phones.join(',') !== saved.map((a) => a.phone).join(',');

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const list = clean(draft) && !phones.includes(clean(draft)) ? [...phones, clean(draft)] : phones;
    setSaving(true);
    try {
      const d = await testAccountsApi.save(list);
      load(d.data);
      setDraft('');
      toast.success(ar ? 'اتحفظت الأرقام، وكل رقم فيها مفتوح له كل حاجة' : 'Saved; every number here has everything open');
    } catch (err) {
      toast.error(getApiErrorMessage(err, ar ? 'تعذر الحفظ' : 'Could not save'));
    } finally { setSaving(false); }
  };

  return (
    <div className="flex h-full flex-col">
      <Toaster position="top-center" />
      <SettingsPageHeader
        title={ar ? 'حسابات تجريبية' : 'Test accounts'}
        description={ar
          ? 'أي رقم هنا بيتفتح له كل المواد والدروس والامتحانات والمكتبة والبث، واللي يتضاف بعد كده كمان، ومشاهداته من غير حد. لو الرقم مالوش حساب بيتعمل له حساب طالب. التفعيلات دي مش بتدخل في التقارير المالية. ولما تشيل رقم، بيرجع طالب عادي وبيفضل معاه اللي هو فعّله بنفسه بس.'
          : 'Every number here has every subject, lesson, exam, library item and live room open, new ones too, with no view limit. A number without an account gets a student account. These activations are not in the financial reports. Taking a number off makes it an ordinary student again, keeping only what it activated itself.'}
      />

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" />{ar ? 'جارٍ التحميل...' : 'Loading...'}</p>
      ) : (
        <form onSubmit={save} className="max-w-xl space-y-5 rounded-2xl border border-[#EEEEEE] bg-white p-6">
          <div className="grid gap-1.5">
            <label htmlFor="test-phone" className="text-[13px] font-medium text-[#4B5563]">{ar ? 'رقم الموبايل' : 'Mobile number'}</label>
            <div className="flex gap-2">
              <input id="test-phone" dir="ltr" inputMode="tel" placeholder="01XXXXXXXXX" value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
                className="w-56 rounded-xl border border-[#EEEEEE] px-3 py-2.5 text-[15px] focus:border-[#2137D6] focus:outline-none focus:ring-2 focus:ring-[#2137D6]/20" />
              <button type="button" onClick={add} disabled={!clean(draft)} className="inline-flex items-center gap-1.5 rounded-xl border border-[#2137D6] px-4 text-[14px] font-semibold text-[#2137D6] hover:bg-[#F4F5FD] disabled:opacity-50">
                <Plus className="h-4 w-4" />{ar ? 'إضافة' : 'Add'}
              </button>
            </div>
          </div>

          {phones.length === 0 ? (
            <p className="text-[13px] text-[#6B7280]">{ar ? 'مفيش أرقام لسه.' : 'No numbers yet.'}</p>
          ) : (
            <ul className="divide-y divide-[#F1F5F9] rounded-xl border border-[#EEEEEE]">
              {phones.map((phone) => {
                const account = saved.find((a) => a.phone === phone);
                return (
                  <li key={phone} className="flex items-center gap-3 px-4 py-2.5">
                    <FlaskConical className="h-4 w-4 flex-shrink-0 text-[#2137D6]" />
                    <span dir="ltr" className="font-semibold text-[#111827]">{phone}</span>
                    <span className="flex-1 truncate text-[13px] text-[#6B7280]">{account ? account.name : (ar ? 'هيتفعّل لما تحفظ' : 'Applies when you save')}</span>
                    <button type="button" onClick={() => setPhones(phones.filter((p) => p !== phone))} title={ar ? 'شيل الرقم' : 'Remove'} className="rounded-lg p-1 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600">
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <button type="submit" disabled={saving || (!changed && !clean(draft))} className="inline-flex items-center gap-2 rounded-xl bg-[#2137D6] px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-[#1C2EB8] disabled:opacity-50">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}{ar ? 'حفظ' : 'Save'}
          </button>
        </form>
      )}
    </div>
  );
}

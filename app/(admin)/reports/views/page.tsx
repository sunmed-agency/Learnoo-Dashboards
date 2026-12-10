"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { Eye, Loader2, MonitorSmartphone, RotateCcw, Timer, Zap } from 'lucide-react';
import { viewReportsApi, type DailyViewReport } from '@/src/lib/api';

/**
 * The daily views report (built every morning at 8 for the day before): counted views, views given
 * back (under 5 minutes watched), fast views of one lesson, and accounts that played on more than
 * one device. Today shows the figures so far.
 */
export default function DailyViewsReportPage() {
  const ar = useLocale() === 'ar';
  const tr = (a: string, e: string) => (ar ? a : e);
  const [day, setDay] = useState<string | undefined>(undefined);
  const [report, setReport] = useState<DailyViewReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    viewReportsApi.daily(day)
      .then((res) => { if (active) setReport(res.data); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [day]);

  const time = (iso: string) => new Date(iso).toLocaleTimeString(ar ? 'ar-EG' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  const t = report?.totals;
  const cards = t ? [
    { label: tr('مشاهدات اتحسبت', 'Views counted'), value: t.counted, icon: Eye, cls: 'text-[#2137D6] bg-[#F4F6FD]' },
    { label: tr('رجعت للطلاب (أقل من 5 دقايق)', 'Given back (under 5 min)'), value: t.given_back, icon: RotateCcw, cls: 'text-amber-700 bg-amber-50' },
    { label: tr('مستنية 5 دقايق', 'Waiting 5 min'), value: t.pending, icon: Timer, cls: 'text-blue-700 bg-blue-50' },
    { label: tr('أوفلاين / إصدار قديم', 'Offline / old app'), value: t.offline_or_old_app, icon: Eye, cls: 'text-slate-700 bg-slate-100' },
    { label: tr('طلاب اتفرجوا', 'Students who watched'), value: t.students, icon: Eye, cls: 'text-emerald-700 bg-emerald-50' },
    { label: tr('تبديل بين الأجهزة', 'Device switches'), value: t.device_switches, icon: MonitorSmartphone, cls: 'text-purple-700 bg-purple-50' },
  ] : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">{tr('تقرير المشاهدات اليومي', 'Daily views report')}</h1>
          <p className="mt-1 text-sm text-[#6B7280]">{tr('بيتعمل كل يوم الساعة 8 الصبح عن اليوم اللي قبله، ويوصلك عليه إشعار. النهارده بيظهر لحد دلوقتي.', 'Built every day at 8 AM for the day before, with a notification. Today shows the figures so far.')}</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-[#475569]">
          {tr('اليوم', 'Day')}
          <input type="date" dir="ltr" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm" value={day ?? report?.day ?? ''} onChange={(e) => { setLoading(true); setFailed(false); setDay(e.target.value || undefined); }} />
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-[#2137D6]" /></div>
      ) : failed || !report || !t ? (
        <p className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-center text-sm text-[#6B7280]">{tr('تعذر تحميل التقرير. حاول مرة أخرى.', 'Could not load the report. Please try again.')}</p>
      ) : (
        <>
          {report.live && <p className="text-xs text-[#6B7280]">{tr('أرقام لحد دلوقتي (التقرير النهائي بيتعمل الصبح).', 'Figures so far (the final report is built in the morning).')}</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {cards.map((c) => (
              <div key={c.label} className="rounded-2xl border border-[#F1F5F9] bg-white p-4 shadow-sm">
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${c.cls}`}><c.icon className="h-4 w-4" /></span>
                <p className="mt-3 text-2xl font-bold text-[#111827]">{c.value}</p>
                <p className="mt-1 text-xs text-[#6B7280]">{c.label}</p>
              </div>
            ))}
          </div>

          <section className="rounded-2xl border border-[#F1F5F9] bg-white shadow-sm">
            <h2 className="flex items-center gap-2 border-b border-[#F1F5F9] px-4 py-3 text-base font-bold text-[#111827]"><Zap className="h-4 w-4 text-amber-600" />{tr('مشاهدات سريعة لنفس الدرس (أقل من 30 دقيقة بينهم)', 'Fast views of one lesson (under 30 minutes apart)')}</h2>
            {report.fast_views.length === 0 ? (
              <p className="p-4 text-sm text-[#6B7280]">{tr('مفيش', 'None')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead><tr className="text-start text-xs text-[#6B7280]">
                    <th className="px-4 py-2 text-start">{tr('الطالب', 'Student')}</th><th className="px-4 py-2 text-start">{tr('الدرس', 'Lesson')}</th>
                    <th className="px-4 py-2 text-start">{tr('المشاهدات', 'Views')}</th><th className="px-4 py-2 text-start">{tr('الأجهزة', 'Devices')}</th><th className="px-4 py-2 text-start">{tr('من - إلى', 'From - to')}</th>
                  </tr></thead>
                  <tbody>
                    {report.fast_views.map((r) => (
                      <tr key={`${r.user_id}-${r.chapter_id}`} className="border-t border-[#F3F4F6]">
                        <td className="px-4 py-2"><Link className="font-semibold text-[#2137D6] hover:underline" href={`/students/${r.user_id}`}>{r.name || '—'}</Link> <span dir="ltr" className="text-xs text-[#9CA3AF]">{r.phone}</span></td>
                        <td className="px-4 py-2">{r.chapter || '—'}</td>
                        <td className="px-4 py-2 font-bold">{r.views}</td>
                        <td className={`px-4 py-2 ${r.devices > 1 ? 'font-bold text-red-700' : ''}`}>{r.devices}</td>
                        <td className="px-4 py-2" dir="ltr">{time(r.first_at)} - {time(r.last_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[#F1F5F9] bg-white shadow-sm">
            <h2 className="flex items-center gap-2 border-b border-[#F1F5F9] px-4 py-3 text-base font-bold text-[#111827]"><MonitorSmartphone className="h-4 w-4 text-purple-700" />{tr('حسابات اتشغّلت من أكتر من جهاز', 'Accounts played on more than one device')}</h2>
            {report.device_switches.length === 0 ? (
              <p className="p-4 text-sm text-[#6B7280]">{tr('مفيش', 'None')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead><tr className="text-xs text-[#6B7280]">
                    <th className="px-4 py-2 text-start">{tr('الطالب', 'Student')}</th><th className="px-4 py-2 text-start">{tr('مرات التبديل', 'Switches')}</th><th className="px-4 py-2 text-start">{tr('عدد الـ IP', 'IPs')}</th>
                  </tr></thead>
                  <tbody>
                    {report.device_switches.map((r) => (
                      <tr key={r.user_id} className="border-t border-[#F3F4F6]">
                        <td className="px-4 py-2"><Link className="font-semibold text-[#2137D6] hover:underline" href={`/students/${r.user_id}`}>{r.name || '—'}</Link> <span dir="ltr" className="text-xs text-[#9CA3AF]">{r.phone}</span></td>
                        <td className="px-4 py-2 font-bold">{r.switches}</td>
                        <td className="px-4 py-2">{r.ips}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

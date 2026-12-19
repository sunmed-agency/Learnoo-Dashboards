"use client";

import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { toast } from 'sonner';
import Link from 'next/link';
import { Download, Loader2, Search, Trash2 } from 'lucide-react';
import api, { coursesApi, type DownloadRevocation, type OfflineDownloadStats } from '@/src/lib/api';
import OfflineDownloadsTable, { formatBytes } from '@/components/students/profile/OfflineDownloadsTable';
import { useCurrentUser } from '@/src/hooks/useAuth';
import { can } from '@/src/lib/permissions';

/**
 * Deleting students' offline downloads from their phones: every download, or one subject's.
 * Deleted lessons and subjects are ordered off the phones on their own; this page lists those too.
 * The app deletes them the next time it opens with internet (app versions from 1.2.3).
 */
export default function OfflineDownloadsPage() {
  const ar = useLocale() === 'ar';
  const { role, user } = useCurrentUser();
  const allowed = role === 'Super Admin' || (role === 'Admin' && can(user, 'content.delete'));
  const [orders, setOrders] = useState<DownloadRevocation[]>([]);
  const [courses, setCourses] = useState<{ id: number; title: string }[]>([]);
  const [courseId, setCourseId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<'all' | 'course' | null>(null);
  const [stats, setStats] = useState<OfflineDownloadStats | null>(null);
  const [phone, setPhone] = useState('');
  const [searched, setSearched] = useState<OfflineDownloadStats['students'] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    api.ownerOperations.offlineDownloads().then(res => { if (active) setStats(res.data); }).catch(() => {});
    return () => { active = false; };
  }, [allowed]);

  async function searchPhone(e: React.FormEvent) {
    e.preventDefault();
    if (phone.replace(/\D/g, '').length < 4) return;
    setSearching(true);
    try { setSearched((await api.ownerOperations.offlineDownloads(phone)).data.students); }
    catch { toast.error(ar ? 'معرفناش ندوّر، جرّب تاني' : 'Search failed, try again'); }
    finally { setSearching(false); }
  }

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    Promise.all([api.ownerOperations.downloadRevocations(), coursesApi.list({ per_page: 1000 })])
      .then(([list, subjects]) => {
        if (!active) return;
        setOrders(list.data);
        setCourses(subjects.data.map(c => ({ id: Number(c.id), title: String((c as { attributes?: { title?: string } }).attributes?.title ?? c.id) })));
        setError(false);
      })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [allowed]);

  async function revoke(scope: 'all' | 'course') {
    const subject = courses.find(c => String(c.id) === courseId);
    if (scope === 'course' && !subject) return;
    const question = scope === 'all'
      ? (ar ? 'هتتمسح كل التحميلات الأوف لاين من موبايلات كل الطلاب. متأكد؟' : 'Every offline download will be deleted from every student\'s phone. Sure?')
      : (ar ? `هتتمسح تحميلات مادة «${subject!.title}» من موبايلات الطلاب. متأكد؟` : `Downloads of "${subject!.title}" will be deleted from students' phones. Sure?`);
    if (!window.confirm(question)) return;
    setBusy(scope);
    try {
      const made = await api.ownerOperations.revokeDownloads(scope, scope === 'course' ? subject!.id : undefined);
      setOrders(prev => [made.data, ...prev]);
      setCourseId('');
      toast.success(ar ? 'تمام، هتتمسح من الموبايلات أول ما التطبيق يفتح على النت' : 'Done: phones delete them the next time the app opens online');
    } catch {
      toast.error(ar ? 'معرفناش نحفظ الطلب، جرّب تاني' : 'Could not save the order, try again');
    } finally { setBusy(null); }
  }

  if (role && !allowed) return <p className="p-8 text-center text-sm text-[#64748B]">{ar ? 'الصفحة دي محتاجة صلاحية حذف المحتوى.' : 'This page needs the delete-content permission.'}</p>;

  const scopeText = (o: DownloadRevocation) => o.scope === 'all'
    ? (ar ? 'كل التحميلات' : 'Every download')
    : `${o.scope === 'course' ? (ar ? 'مادة' : 'Subject') : (ar ? 'درس' : 'Lesson')}: ${o.target_title ?? `#${o.target_id}`}`;

  return <div className="mx-auto max-w-5xl space-y-6 pb-12">
    <header className="flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2137D6]/10 text-[#2137D6]"><Download className="h-5 w-5" /></span>
      <div>
        <h1 className="text-xl font-bold text-[#0F172A]">{ar ? 'تحميلات الطلاب الأوف لاين' : 'Students\' offline downloads'}</h1>
        <p className="mt-1 text-sm text-[#64748B]">{ar
          ? 'امسح الدروس اللي الطلاب نزّلوها على موبايلاتهم. أي درس أو مادة بتتحذف بتتمسح تحميلاتها لوحدها. الموبايل بيمسحها أول ما التطبيق يفتح على النت (من نسخة 1.2.3)، ولو الطالب نزّل الدرس تاني بعد كده بيفضل عنده.'
          : 'Delete lessons students downloaded to their phones. A deleted lesson or subject has its downloads deleted on its own. Phones delete them the next time the app opens online (from version 1.2.3); a lesson downloaded again afterwards stays.'}</p>
      </div>
    </header>

    <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {[
        [ar ? 'تحميلات على الموبايلات' : 'Downloads on phones', stats?.totals.downloads],
        [ar ? 'طلاب عندهم تحميلات' : 'Students with downloads', stats?.totals.students],
        [ar ? 'الحجم الكلي' : 'Total size', stats ? formatBytes(stats.totals.size) : undefined],
        [ar ? 'اتمسحت من الموبايلات' : 'Removed from phones', stats?.totals.removed],
      ].map(([label, value]) => <div key={String(label)} className="rounded-2xl border border-[#EEF0F6] bg-white p-4">
        <p className="text-xs text-[#64748B]">{label}</p>
        <p className="mt-1 text-2xl font-bold text-[#0F172A]" dir="ltr">{value ?? '…'}</p>
      </div>)}
    </section>

    <section className="grid gap-4 md:grid-cols-2">
      <div className="rounded-2xl border border-[#EEF0F6] bg-white p-5">
        <h2 className="font-bold text-[#0F172A]">{ar ? 'أكتر المواد متحمّلة' : 'Most downloaded subjects'}</h2>
        {!stats?.top_courses.length ? <p className="mt-3 text-sm text-[#64748B]">{ar ? 'لسه مفيش' : 'None yet'}</p>
          : <ol className="mt-3 space-y-2 text-sm">{stats.top_courses.map((c, i) => {
            const max = stats.top_courses[0].downloads || 1;
            return <li key={c.course_id ?? i}>
              <div className="flex items-center justify-between gap-2"><span className="font-medium text-[#0F172A]">{i + 1}. {c.course_title ?? (ar ? 'من غير مادة' : 'No subject')}</span>
                <span className="whitespace-nowrap text-xs text-[#64748B]">{c.downloads} {ar ? 'تحميل' : 'downloads'} · {c.students} {ar ? 'طالب' : 'students'}</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-[#EEF0F6]"><div className="h-1.5 rounded-full bg-[#2137D6]" style={{ width: `${Math.max(4, (c.downloads / max) * 100)}%` }} /></div>
            </li>;
          })}</ol>}
      </div>
      <div className="rounded-2xl border border-[#EEF0F6] bg-white p-5">
        <h2 className="font-bold text-[#0F172A]">{ar ? 'أكتر الدروس متحمّلة' : 'Most downloaded lessons'}</h2>
        {!stats?.top_lessons.length ? <p className="mt-3 text-sm text-[#64748B]">{ar ? 'لسه مفيش' : 'None yet'}</p>
          : <ol className="mt-3 divide-y divide-[#EEF0F6] text-sm">{stats.top_lessons.map((l, i) => <li key={l.chapter_id} className="flex items-center justify-between gap-2 py-2">
            <span><span className="font-medium text-[#0F172A]">{i + 1}. {l.title ?? `#${l.chapter_id}`}</span>{l.course_title && <span className="block text-xs text-[#64748B]">{l.course_title}</span>}</span>
            <span className="whitespace-nowrap text-xs text-[#64748B]">{l.downloads} {ar ? 'تحميل' : 'downloads'}</span>
          </li>)}</ol>}
      </div>
    </section>

    <section className="rounded-2xl border border-[#EEF0F6] bg-white p-5">
      <h2 className="font-bold text-[#0F172A]">{ar ? 'تحميلات طالب معيّن' : "One student's downloads"}</h2>
      <form onSubmit={searchPhone} className="mt-3 flex flex-wrap gap-2">
        <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" dir="ltr" placeholder={ar ? 'رقم موبايل الطالب' : "Student's phone number"} className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" />
        <button type="submit" disabled={searching || phone.replace(/\D/g, '').length < 4} className="inline-flex items-center gap-2 rounded-xl bg-[#2137D6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}{ar ? 'دوّر' : 'Search'}
        </button>
      </form>
      {searched && (!searched.length ? <p className="mt-3 text-sm text-[#64748B]">{ar ? 'مفيش طالب بالرقم ده' : 'No student with this number'}</p>
        : <div className="mt-4 space-y-5">{searched.map(s => <div key={s.id}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <Link href={`/students/${s.id}?tab=downloads`} className="font-bold text-[#2137D6] hover:underline">{s.name} · <bdi dir="ltr">{s.phone}</bdi></Link>
            <span className="text-xs text-[#64748B]">{s.downloads.filter(d => !d.removed_at).length} {ar ? 'على الموبايل دلوقتي' : 'on the phone now'}</span>
          </div>
          <OfflineDownloadsTable rows={s.downloads} />
        </div>)}</div>)}
    </section>

    <section className="grid gap-4 md:grid-cols-2">
      <div className="rounded-2xl border border-[#EEF0F6] bg-white p-5">
        <h2 className="font-bold text-[#0F172A]">{ar ? 'تحميلات مادة معيّنة' : 'One subject\'s downloads'}</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <select value={courseId} onChange={e => setCourseId(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm">
            <option value="">{ar ? 'اختار المادة' : 'Pick a subject'}</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <button type="button" disabled={!courseId || busy !== null} onClick={() => revoke('course')} className="inline-flex items-center gap-2 rounded-xl bg-[#2137D6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {busy === 'course' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{ar ? 'امسح تحميلاتها' : 'Delete its downloads'}
          </button>
        </div>
      </div>
      <div className="rounded-2xl border border-red-100 bg-red-50/40 p-5">
        <h2 className="font-bold text-[#0F172A]">{ar ? 'كل التحميلات' : 'Every download'}</h2>
        <p className="mt-1 text-xs text-[#64748B]">{ar ? 'بيمسح كل الدروس المتنزّلة من موبايلات كل الطلاب.' : 'Deletes every downloaded lesson from every student\'s phone.'}</p>
        <button type="button" disabled={busy !== null} onClick={() => revoke('all')} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy === 'all' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{ar ? 'امسح كل التحميلات' : 'Delete every download'}
        </button>
      </div>
    </section>

    <section className="rounded-2xl border border-[#EEF0F6] bg-white p-5">
      <h2 className="font-bold text-[#0F172A]">{ar ? 'اللي اتطلب مسحه' : 'Deletion orders'}</h2>
      {error ? <p role="alert" className="mt-3 text-sm text-red-600">{ar ? 'معرفناش نحمّل القايمة' : 'Could not load the list'}</p>
        : loading ? <p className="mt-3 text-sm text-[#64748B]">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p>
        : !orders.length ? <p className="mt-3 text-sm text-[#64748B]">{ar ? 'لسه مفيش' : 'None yet'}</p>
        : <ul className="mt-3 divide-y divide-[#EEF0F6] text-sm">
          {orders.map(o => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span className="font-medium text-[#0F172A]">{scopeText(o)}</span>
            <span className="text-xs text-[#64748B]">{o.created_by ?? (ar ? 'حذف من المحتوى' : 'Content deleted')} · {o.created_at ? new Date(o.created_at).toLocaleString(ar ? 'ar-EG' : 'en-GB') : ''}</span>
          </li>)}
        </ul>}
    </section>
  </div>;
}

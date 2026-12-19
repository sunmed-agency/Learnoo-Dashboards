'use client';

import React from 'react';
import { useLocale } from 'next-intl';
import type { OfflineDownloadRow } from '@/src/lib/api';

export function formatBytes(bytes: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes; let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i > 2 ? 1 : 0)} ${units[i]}`;
}

const when = (value: string | null, ar: boolean) => value
  ? new Intl.DateTimeFormat(ar ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '—';

/** A student's offline downloads: on the phone now first, then those that left it. */
export default function OfflineDownloadsTable({ rows }: { rows: OfflineDownloadRow[] }) {
  const ar = useLocale() === 'ar';
  if (!rows.length) return <p className="rounded-xl bg-[#F9FAFB] px-4 py-6 text-center text-sm text-[#6B7280]">{ar ? 'مفيش تحميلات اتبلّغ عنها (التطبيق بيبلّغ من نسخة 1.2.3)' : 'No downloads reported (the app reports from version 1.2.3)'}</p>;
  return <div className="overflow-x-auto">
    <table className="w-full min-w-[640px] text-sm">
      <thead><tr className="border-b border-[#EEF0F6] text-start text-xs text-[#64748B]">
        <th className="py-2 text-start font-medium">{ar ? 'الدرس' : 'Lesson'}</th>
        <th className="py-2 text-start font-medium">{ar ? 'المادة' : 'Subject'}</th>
        <th className="py-2 text-start font-medium">{ar ? 'تاريخ التحميل' : 'Downloaded'}</th>
        <th className="py-2 text-start font-medium">{ar ? 'الحجم' : 'Size'}</th>
        <th className="py-2 text-start font-medium">{ar ? 'المشاهدات' : 'Views'}</th>
        <th className="py-2 text-start font-medium">{ar ? 'الحالة' : 'Status'}</th>
      </tr></thead>
      <tbody className="divide-y divide-[#EEF0F6]">
        {rows.map(r => <tr key={r.id} className={r.removed_at ? 'text-[#94A3B8]' : 'text-[#0F172A]'}>
          <td className="py-2.5 pe-3 font-medium">{r.title ?? `#${r.chapter_id}`}</td>
          <td className="py-2.5 pe-3">{r.course_title ?? '—'}</td>
          <td className="py-2.5 pe-3 whitespace-nowrap">{when(r.downloaded_at, ar)}</td>
          <td className="py-2.5 pe-3 whitespace-nowrap"><bdi dir="ltr">{formatBytes(r.size)}</bdi></td>
          <td className="py-2.5 pe-3 whitespace-nowrap"><bdi dir="ltr">{r.max_views ? `${r.views} / ${r.max_views}` : r.views}</bdi></td>
          <td className="py-2.5 whitespace-nowrap">{r.removed_at
            ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs">{ar ? 'اتمسح' : 'Removed'} · {when(r.removed_at, ar)}</span>
            : <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">{ar ? 'على الموبايل' : 'On the phone'}</span>}</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

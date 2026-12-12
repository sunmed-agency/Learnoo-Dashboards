'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/src/lib/api';

/** `new` = a new lecture named after the session; otherwise a lecture id. */
export type LiveLectureChoice = 'new' | string;

/**
 * Where the session's lesson goes in the subject's curriculum: one of the
 * chosen subjects' lectures, or a new lecture named after the session.
 */
export function LiveLecturePicker({ courseIds, value, onChange }: {
  courseIds: string[];
  value: LiveLectureChoice;
  onChange: (value: LiveLectureChoice) => void;
}) {
  const t = useTranslations('liveSessions.lesson');
  const [groups, setGroups] = useState<{ courseId: string; course: string; lectures: { id: string; title: string }[] }[]>([]);
  const [loading, setLoading] = useState(false);
  const key = courseIds.join(',');

  useEffect(() => {
    let alive = true;
    const ids = key ? key.split(',') : [];
    if (ids.length === 0) { setGroups([]); return; }
    setLoading(true);
    Promise.all(ids.map(async (id) => {
      const [course, lectures] = await Promise.all([
        api.courses.get(Number(id)).catch(() => null),
        api.lectures.list({ course_id: id }).catch(() => null),
      ]);
      return {
        courseId: id,
        course: String(course?.data?.attributes?.title ?? ''),
        lectures: (lectures?.data ?? [])
          .slice()
          .sort((a, b) => Number(a.attributes?.order ?? 0) - Number(b.attributes?.order ?? 0))
          .map((l) => ({ id: String(l.id), title: String(l.attributes?.title ?? '') })),
      };
    })).then((result) => {
      if (!alive) return;
      setGroups(result);
      // A lecture that no longer belongs to the chosen subjects falls back to a new one.
      if (value !== 'new' && !result.some((g) => g.lectures.some((l) => l.id === value))) onChange('new');
    }).finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <div className="md:col-span-2 flex flex-col gap-2">
      <label className="text-[13px] font-bold text-[#1E293B]">{t('lecture')}</label>
      <select
        value={value}
        disabled={courseIds.length === 0 || loading}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-4 py-3 rounded-xl border border-[#E2E8F0] focus:ring-2 focus:ring-[#2563EB] focus:border-transparent outline-none transition-all text-[14px] disabled:bg-slate-50"
      >
        <option value="new">{t('newLecture')}</option>
        {groups.map((g) => (
          <optgroup key={g.courseId} label={g.course || t('subject')}>
            {g.lectures.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </optgroup>
        ))}
      </select>
      <p className="text-[12px] text-[#64748B]">{loading ? t('loadingLectures') : courseIds.length === 0 ? t('pickSubjectFirst') : t('lectureHint')}</p>
    </div>
  );
}

/** The request fields for a choice. */
export function liveLectureFields(choice: LiveLectureChoice): { lecture_id?: number; new_lecture?: boolean } {
  return choice === 'new' ? { new_lecture: true } : { lecture_id: Number(choice) };
}

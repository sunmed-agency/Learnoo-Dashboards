'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useLocale } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { BookOpen, Building2, ChevronDown, ChevronLeft, ChevronRight, FolderOpen, GraduationCap, Landmark, Layers, Loader2, MapPin, Search, X } from 'lucide-react';
import api, { getApiErrorMessage, type StaffScope, type StaffScopeTree, type StaffScopeType } from '@/src/lib/api';

/**
 * Assign a supervisor or teacher to parts of the academic plan: tick any number of
 * universities, faculties, centers, terms, subjects or lectures. Nothing ticked = no limit.
 * Ticking a branch covers everything under it.
 */

type Key = `${StaffScopeType}:${number}`;

/** A slow or dropped connection must not spin forever: give up after 15 seconds (react-query retries). */
const NETWORK_TIMEOUT = 'staff-scope-timeout';
function withTimeout<T>(request: Promise<T>): Promise<T> {
  return Promise.race([request, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(NETWORK_TIMEOUT)), 15000))]);
}
/** "Failed to fetch" and the timeout mean the connection, not the data. */
function loadError(error: unknown, ar: boolean, fallback: string): string {
  const message = error instanceof Error ? error.message : '';
  if (message === NETWORK_TIMEOUT || /failed to fetch|network|load failed/i.test(message)) {
    return ar ? 'الاتصال بالإنترنت فصل أو بطيء، فماقدرناش نحمّل. اتأكد من النت ودوس «حاول تاني».' : 'The internet connection dropped or is slow. Check it and press Retry.';
  }
  return getApiErrorMessage(error, fallback);
}
const key = (type: StaffScopeType, id: number): Key => `${type}:${id}`;

const KINDS: Record<string, { ar: string; en: string; icon: React.ElementType }> = {
  university: { ar: 'جامعة', en: 'University', icon: Landmark },
  faculty: { ar: 'كلية', en: 'Faculty', icon: Building2 },
  center: { ar: 'سنتر', en: 'Center', icon: MapPin },
  department: { ar: 'ترم / قسم', en: 'Term / department', icon: Layers },
  course: { ar: 'مادة', en: 'Subject', icon: BookOpen },
  lecture: { ar: 'محاضرة / فولدر', en: 'Lecture / folder', icon: FolderOpen },
};

interface Props {
  /** The account being assigned (a supervisor or a teacher). */
  account: { id: string; name: string; role: 'supervisor' | 'teacher' };
  onClose: () => void;
  onSaved?: (scope: StaffScope) => void;
}

export default function StaffScopeEditor({ account, onClose, onSaved }: Props) {
  const ar = useLocale() === 'ar';
  const queryClient = useQueryClient();
  // null = not touched yet: what is saved now.
  const [edited, setSelected] = useState<Set<Key> | null>(null);
  const [open, setOpen] = useState<Set<Key>>(new Set());
  const [search, setSearch] = useState('');
  const [lectureNames, setLectureNames] = useState<Record<number, { title: string; course_id: number }>>({});

  const treeQuery = useQuery({ queryKey: ['staff-scope-tree'], queryFn: () => withTimeout(api.staffScope.tree()), staleTime: 60 * 1000, retry: 2 });
  const scopeQuery = useQuery({ queryKey: ['staff-scope', account.id], queryFn: () => withTimeout(api.staffScope.get(account.id)), retry: 2 });

  const saved = scopeQuery.data?.data;
  const initial = useMemo(() => new Set<Key>(saved ? [
    ...saved.category.map((id) => key('category', id)),
    ...saved.course.map((id) => key('course', id)),
    ...saved.lecture.map((id) => key('lecture', id)),
  ] : []), [saved]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose]);

  const tree = treeQuery.data?.data;
  const index = useMemo(() => buildIndex(tree), [tree]);
  const picked = edited ?? initial;

  /** Is this node covered by a ticked branch above it? */
  const coveredByParent = (type: StaffScopeType, id: number): boolean => {
    let categoryId: number | null | undefined;
    if (type === 'lecture') {
      const courseId = lectureNames[id]?.course_id;
      if (courseId === undefined) return false;
      if (picked.has(key('course', courseId))) return true;
      categoryId = index.course.get(courseId)?.category_id;
    } else if (type === 'course') {
      categoryId = index.course.get(id)?.category_id;
    } else {
      categoryId = index.category.get(id)?.parent_id;
    }
    while (categoryId != null) {
      if (picked.has(key('category', categoryId))) return true;
      categoryId = index.category.get(categoryId)?.parent_id;
    }
    return false;
  };

  const toggle = (type: StaffScopeType, id: number) => setSelected((prev) => {
    const next = new Set(prev ?? initial);
    const k = key(type, id);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });
  const toggleOpen = (k: Key) => setOpen((prev) => { const next = new Set(prev); if (next.has(k)) next.delete(k); else next.add(k); return next; });

  const save = useMutation({
    mutationFn: async () => {
      // A node already covered by a ticked branch above it adds nothing: leave it out.
      const ids = (type: StaffScopeType) => [...picked].filter((k) => k.startsWith(`${type}:`)).map((k) => Number(k.split(':')[1])).filter((id) => !coveredByParent(type, id));
      return withTimeout(api.staffScope.save(account.id, { category: ids('category'), course: ids('course'), lecture: ids('lecture') }));
    },
    onSuccess: (res) => {
      toast.success(res.data.limited ? (ar ? 'النطاق اتحفظ' : 'Assignment saved') : (ar ? 'اتشال النطاق: بقى يشوف كل حاجة' : 'Assignment cleared: no limit'));
      queryClient.invalidateQueries({ queryKey: ['staff-scope', account.id] });
      queryClient.invalidateQueries({ queryKey: ['supervisors'] });
      onSaved?.(res.data);
      onClose();
    },
    onError: (error) => toast.error(loadError(error, ar, ar ? 'ماقدرناش نحفظ النطاق' : 'Could not save the assignment')),
  });

  const term = search.trim().toLowerCase();
  const matches = (text: string) => !term || text.toLowerCase().includes(term);
  /** Does this category, or anything under it, match the search? */
  const categoryMatches = (id: number): boolean => {
    const c = index.category.get(id);
    if (!c) return false;
    if (matches(c.name)) return true;
    return (index.childCategories.get(id) ?? []).some((child) => categoryMatches(child.id))
      || (index.coursesIn.get(id) ?? []).some((course) => matches(course.title));
  };

  const chips = [...picked].map((k) => {
    const [type, raw] = k.split(':') as [StaffScopeType, string];
    const id = Number(raw);
    const known = scopeQuery.data?.data.items.find((i) => i.type === type && i.id === id);
    const name = type === 'category' ? index.category.get(id)?.name
      : type === 'course' ? index.course.get(id)?.title
        : lectureNames[id]?.title ?? known?.name;
    const kind = type === 'category' ? index.category.get(id)?.type ?? known?.kind ?? 'department' : type;
    return { k, type, id, name: name ?? known?.name ?? `#${id}`, kind };
  });

  const loading = treeQuery.isLoading || scopeQuery.isLoading;
  const error = treeQuery.isError ? treeQuery.error : scopeQuery.isError ? scopeQuery.error : null;
  const Chevron = ar ? ChevronLeft : ChevronRight;

  const row = (type: StaffScopeType, id: number, label: string, kind: string, depth: number, expandable: boolean, extra?: React.ReactNode) => {
    const k = key(type, id);
    const covered = coveredByParent(type, id);
    const checked = covered || picked.has(k);
    const Icon = KINDS[kind]?.icon ?? Layers;
    const isOpen = open.has(k) || (!!term && type === 'category');
    return (
      <div key={k}>
        <div className="flex items-center gap-1.5 rounded-lg py-1.5 pe-2 hover:bg-[#F9FAFB]" style={{ paddingInlineStart: depth * 20 + 4 }}>
          {expandable ? (
            <button type="button" onClick={() => toggleOpen(k)} aria-label={isOpen ? (ar ? 'اقفل' : 'Collapse') : (ar ? 'افتح' : 'Expand')} className="rounded p-0.5 text-[#9CA3AF] hover:text-[#111827]">
              {isOpen ? <ChevronDown className="h-4 w-4" /> : <Chevron className="h-4 w-4" />}
            </button>
          ) : <span className="w-5" />}
          <label className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 ${covered ? 'cursor-default' : ''}`}>
            <input type="checkbox" checked={checked} disabled={covered} onChange={() => toggle(type, id)} className="h-4 w-4 shrink-0 rounded border-gray-300 text-[#2137D6] focus:ring-[#2137D6]" />
            <Icon className="h-4 w-4 shrink-0 text-[#6B7280]" />
            <span className="truncate text-[14px] text-[#111827]">{label}</span>
            <span className="shrink-0 text-[11px] text-[#9CA3AF]">{ar ? KINDS[kind]?.ar : KINDS[kind]?.en}</span>
            {covered && <span className="shrink-0 rounded bg-[#F4F5FD] px-1.5 text-[11px] text-[#2137D6]">{ar ? 'ضمن اختيار أعلى' : 'Covered above'}</span>}
          </label>
        </div>
        {expandable && isOpen && extra}
      </div>
    );
  };

  const renderCategory = (id: number, depth: number): React.ReactNode => {
    const c = index.category.get(id);
    if (!c || (term && !categoryMatches(id))) return null;
    const children = index.childCategories.get(id) ?? [];
    const courses = (index.coursesIn.get(id) ?? []).filter((course) => !term || matches(course.title) || matches(c.name));
    return row('category', id, c.name, c.type, depth, children.length + courses.length > 0, (
      <>
        {children.map((child) => renderCategory(child.id, depth + 1))}
        {courses.map((course) => row('course', course.id, course.title, 'course', depth + 1, true,
          <CourseLectures courseId={course.id} depth={depth + 2} onLoaded={(list) => setLectureNames((prev) => ({ ...prev, ...Object.fromEntries(list.map((l) => [l.id, { title: l.title, course_id: l.course_id }])) }))}
            render={(l) => row('lecture', l.id, l.title, 'lecture', depth + 2, false)} ar={ar} />))}
      </>
    ));
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-labelledby="staff-scope-title" className="flex h-full w-full max-w-xl flex-col bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#F3F4F6] px-5 py-4">
          <div className="min-w-0">
            <h2 id="staff-scope-title" className="text-[17px] font-bold text-[#111827]">{ar ? 'النطاق: يشتغل على إيه' : 'Assignment: what they work on'}</h2>
            <p className="mt-0.5 truncate text-[13px] text-[#6B7280]">{account.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} className="rounded-xl p-2 text-[#6B7280] hover:bg-[#F3F4F6]"><X className="h-5 w-5" /></button>
        </div>

        <div className="border-b border-[#F3F4F6] px-5 py-3 text-[13px] leading-6 text-[#4B5563]">
          {ar
            ? <>علّم على جامعة أو كلية أو سنتر أو ترم أو مادة أو محاضرة، وتقدر تختار أكتر من حاجة. {account.role === 'teacher' ? 'المدرّس' : 'المشرف'} هيشوف ويعدّل اللي اخترته وكل اللي تحته بس، ومش هيظهر له أي حاجة تانية في لوحة التحكم. {account.role === 'teacher' ? 'ولو ماعلّمتش على حاجة يفضل يشوف مواده هو بس.' : 'ولو ماعلّمتش على حاجة يفضل يشوف كل حاجة صلاحياته بتسمح بيها.'}</>
            : <>Tick any number of universities, faculties, centers, terms, subjects or lectures. The {account.role === 'teacher' ? 'teacher' : 'supervisor'} only sees and changes what you tick and everything under it; nothing else shows in their dashboard. {account.role === 'teacher' ? 'With nothing ticked they keep seeing only their own subjects.' : 'With nothing ticked they see everything their permissions allow.'}</>}
        </div>

        {chips.length > 0 && (
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto border-b border-[#F3F4F6] px-5 py-3">
            {chips.map((chip) => (
              <span key={chip.k} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#F4F5FD] py-1 pe-1 ps-2.5 text-[12px] font-semibold text-[#2137D6]">
                <span className="truncate">{chip.name}</span>
                <span className="font-normal text-[#2137D6]/60">· {ar ? KINDS[chip.kind]?.ar : KINDS[chip.kind]?.en}</span>
                <button type="button" onClick={() => toggle(chip.type, chip.id)} aria-label={ar ? 'شيل' : 'Remove'} className="rounded-full p-0.5 hover:bg-[#2137D6]/10"><X className="h-3.5 w-3.5" /></button>
              </span>
            ))}
          </div>
        )}

        <div className="px-5 pt-3">
          <label className="relative block">
            <span className="sr-only">{ar ? 'دوّر' : 'Search'}</span>
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ar ? 'دوّر على جامعة أو كلية أو مادة' : 'Search a university, faculty or subject'} className="w-full rounded-xl border border-[#EEEEEE] bg-white py-2.5 pe-3 ps-9 text-[14px] focus:border-[#2137D6] focus:outline-none focus:ring-2 focus:ring-[#2137D6]/20" />
          </label>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3">
          {loading && !error ? (
            <div className="space-y-2 px-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-8 animate-pulse rounded-lg bg-gray-100" />)}</div>
          ) : error ? (
            <div className="m-2 space-y-3 rounded-2xl border border-[#EEEEEE] p-4">
              <p className="text-[14px] text-red-600">{loadError(error, ar, ar ? 'ماقدرناش نحمّل المخطط الأكاديمي' : 'Could not load the academic plan')}</p>
              <button type="button" onClick={() => { treeQuery.refetch(); scopeQuery.refetch(); }} className="rounded-xl bg-[#2137D6]/5 px-4 py-2 text-[14px] font-semibold text-[#2137D6] hover:bg-[#2137D6]/10">{ar ? 'حاول تاني' : 'Retry'}</button>
            </div>
          ) : index.roots.length === 0 ? (
            <div className="px-4 py-14 text-center">
              <GraduationCap className="mx-auto h-10 w-10 text-[#C7CDF5]" />
              <p className="mt-3 text-[15px] font-semibold text-[#111827]">{ar ? 'لسه مفيش جامعات أو كليات' : 'No universities or faculties yet'}</p>
            </div>
          ) : (
            index.roots.map((c) => renderCategory(c.id, 0))
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#F3F4F6] px-5 py-4">
          <button type="button" onClick={() => setSelected(new Set())} disabled={picked.size === 0 || save.isPending} className="text-[13px] font-semibold text-[#6B7280] hover:text-red-600 disabled:opacity-40">
            {ar ? 'شيل كل الاختيارات' : 'Clear all'}
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-[14px] font-semibold text-[#4B5563] hover:bg-[#F3F4F6]">{ar ? 'إلغاء' : 'Cancel'}</button>
            <button type="button" onClick={() => save.mutate()} disabled={loading || save.isPending} className="inline-flex items-center gap-2 rounded-xl bg-[#2137D6] px-4 py-2.5 text-[14px] font-semibold text-white shadow-md shadow-[#2137D6]/20 hover:bg-[#1C2EB8] disabled:opacity-50">
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{ar ? 'حفظ النطاق' : 'Save assignment'}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

function CourseLectures({ courseId, depth, onLoaded, render, ar }: {
  courseId: number; depth: number; ar: boolean;
  onLoaded: (list: { id: number; title: string; course_id: number }[]) => void;
  render: (lecture: { id: number; title: string }) => React.ReactNode;
}) {
  const { data, isLoading, isError } = useQuery({ queryKey: ['staff-scope-lectures', courseId], queryFn: () => withTimeout(api.staffScope.lectures(courseId)), staleTime: 60 * 1000, retry: 2 });
  const list = data?.data;
  useEffect(() => { if (list) onLoaded(list); }, [list]); // eslint-disable-line react-hooks/exhaustive-deps
  const pad = { paddingInlineStart: depth * 20 + 30 };
  if (isLoading) return <p className="py-1.5 text-[12px] text-[#9CA3AF]" style={pad}>{ar ? 'بيحمّل المحاضرات…' : 'Loading lectures…'}</p>;
  if (isError) return <p className="py-1.5 text-[12px] text-red-600" style={pad}>{ar ? 'ماقدرناش نحمّل المحاضرات' : 'Could not load lectures'}</p>;
  if (!list?.length) return <p className="py-1.5 text-[12px] text-[#9CA3AF]" style={pad}>{ar ? 'مفيش محاضرات في المادة دي' : 'No lectures in this subject'}</p>;
  return <>{list.map((l) => render(l))}</>;
}

function buildIndex(tree?: StaffScopeTree) {
  const category = new Map((tree?.categories ?? []).map((c) => [c.id, c]));
  const course = new Map((tree?.courses ?? []).map((c) => [c.id, c]));
  const childCategories = new Map<number, StaffScopeTree['categories']>();
  const coursesIn = new Map<number, StaffScopeTree['courses']>();
  const roots: StaffScopeTree['categories'] = [];
  for (const c of tree?.categories ?? []) {
    if (c.parent_id != null && category.has(c.parent_id)) {
      childCategories.set(c.parent_id, [...(childCategories.get(c.parent_id) ?? []), c]);
    } else {
      roots.push(c);
    }
  }
  for (const c of tree?.courses ?? []) {
    if (c.category_id != null) coursesIn.set(c.category_id, [...(coursesIn.get(c.category_id) ?? []), c]);
  }
  return { category, course, childCategories, coursesIn, roots };
}

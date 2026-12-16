'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from 'next-intl';
import { Loader2, Plus, Search, Pencil, Trash2, Download, Eye, EyeOff, KeyRound, X, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, codeGroupsApi, type CodeGroup, type CodeGroupCode } from '@/src/lib/api';
import { DeleteModal } from '@/src/components/ui/DeleteModal';

type Props = { canCreate: boolean; canEdit: boolean; canDelete: boolean };

/**
 * Shared codes: pick a group of subjects, then generate codes for the group.
 * The student types one code on ANY subject of the group and that one subject opens; the code is then used up.
 */
export function SharedCodesTab({ canCreate, canEdit, canDelete }: Props) {
  const ar = useLocale() === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);

  const [groups, setGroups] = useState<CodeGroup[] | null>(null);
  const [courses, setCourses] = useState<{ id: number; title: string }[]>([]);
  const [editing, setEditing] = useState<CodeGroup | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CodeGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [openCodes, setOpenCodes] = useState<Record<number, CodeGroupCode[] | 'loading'>>({});
  const [counts, setCounts] = useState<Record<number, number>>({});

  const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : L('حصلت مشكلة، جرّب تاني.', 'Something went wrong, try again.'));

  const load = useCallback(async () => {
    try {
      const res = await codeGroupsApi.list();
      setGroups(res.data ?? []);
    } catch (e) {
      setGroups([]);
      toast.error(errorText(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
    api.courses
      .list({ per_page: 1000 })
      .then((res) => setCourses((res.data ?? []).map((c) => ({ id: Number(c.id), title: c.attributes?.title ?? `#${c.id}` }))))
      .catch(() => setCourses([]));
  }, [load]);

  const showCodes = async (group: CodeGroup, force = false) => {
    if (openCodes[group.id] && !force) {
      setOpenCodes((s) => { const n = { ...s }; delete n[group.id]; return n; });
      return;
    }
    setOpenCodes((s) => ({ ...s, [group.id]: 'loading' }));
    try {
      const res = await codeGroupsApi.codes(group.id);
      setOpenCodes((s) => ({ ...s, [group.id]: res.data ?? [] }));
    } catch (e) {
      setOpenCodes((s) => { const n = { ...s }; delete n[group.id]; return n; });
      toast.error(errorText(e));
    }
  };

  const download = (group: CodeGroup, rows: { code: string; status?: string; student?: string; opened?: string }[], suffix: string) => {
    import('xlsx').then((XLSX) => {
      const subjects = group.courses.map((c) => c.title).join(' - ');
      const header = rows.some((r) => r.status !== undefined)
        ? ['#', L('الكود', 'Code'), L('الحالة', 'Status'), L('الطالب', 'Student'), L('المادة اللي اتفتحت', 'Subject opened')]
        : ['#', L('الكود', 'Code')];
      const sheet = XLSX.utils.aoa_to_sheet([
        [L('مجموعة', 'Group'), group.name],
        [L('المواد', 'Subjects'), subjects],
        [],
        header,
        ...rows.map((r, i) => (r.status !== undefined ? [i + 1, r.code, r.status, r.student ?? '', r.opened ?? ''] : [i + 1, r.code])),
      ]);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Codes');
      const date = new Date().toISOString().split('T')[0];
      XLSX.writeFile(book, `shared-codes-${group.id}-${suffix}-${date}.xlsx`);
    });
  };

  const generate = async (group: CodeGroup) => {
    const count = counts[group.id] ?? 10;
    if (!Number.isInteger(count) || count < 1 || count > 1000) {
      toast.error(L('العدد من 1 لـ 1000.', 'Between 1 and 1000.'));
      return;
    }
    setBusy(true);
    try {
      const res = await codeGroupsApi.generate(group.id, count);
      setGroups((gs) => gs?.map((g) => (g.id === group.id ? res.group : g)) ?? gs);
      toast.success(L(`اتعمل ${res.data.codes.length} كود`, `${res.data.codes.length} codes generated`));
      download(res.group, res.data.codes.map((code) => ({ code })), 'new');
      if (openCodes[group.id]) showCodes(group, true);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const downloadAll = (group: CodeGroup) => {
    const list = openCodes[group.id];
    if (!Array.isArray(list)) return;
    download(group, list.map((c) => ({
      code: c.code,
      status: c.is_used ? L('اتستخدم', 'Used') : L('متاح', 'Available'),
      student: c.used_by ? `${c.used_by.name}${c.used_by.phone ? ` (${c.used_by.phone})` : ''}` : '',
      opened: c.opened_course?.title ?? '',
    })), 'all');
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await codeGroupsApi.delete(deleting.id);
      setGroups((gs) => gs?.filter((g) => g.id !== deleting.id) ?? gs);
      toast.success(L('المجموعة اتمسحت', 'Group deleted'));
      setDeleting(null);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3 bg-white border border-[#E2E8F0] rounded-2xl p-5">
        <div className="flex flex-col gap-1 max-w-2xl">
          <h3 className="text-base font-bold text-[#1E293B]">{L('الأكواد المشتركة', 'Shared codes')}</h3>
          <p className="text-sm text-[#64748B] leading-relaxed">
            {L(
              'اعمل مجموعة مواد، وبعدين اعمل لها أكواد. الطالب يكتب الكود على أي مادة من مواد المجموعة، فتتفتح المادة دي بس، والكود يتحرق بعدها.',
              'Make a group of subjects, then generate codes for it. A student types a code on any subject of the group; that one subject opens and the code is used up.',
            )}
          </p>
        </div>
        {canCreate && editing === null && (
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#2137D6] text-white text-sm font-medium rounded-xl hover:bg-[#1a2bb0] transition-colors"
          >
            <Plus className="w-4 h-4" />
            {L('مجموعة جديدة', 'New group')}
          </button>
        )}
      </div>

      {editing !== null && (
        <GroupForm
          L={L}
          courses={courses}
          group={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(saved) => {
            setGroups((gs) => {
              const list = gs ?? [];
              return list.some((g) => g.id === saved.id) ? list.map((g) => (g.id === saved.id ? saved : g)) : [saved, ...list];
            });
            setEditing(null);
          }}
          errorText={errorText}
        />
      )}

      {groups === null ? (
        <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#2137D6]" /></div>
      ) : groups.length === 0 ? (
        <div className="py-12 text-center text-sm text-[#64748B] bg-white border border-dashed border-[#E2E8F0] rounded-2xl">
          {L('لسه مفيش مجموعات أكواد مشتركة.', 'No shared code groups yet.')}
        </div>
      ) : (
        groups.map((group) => {
          const list = openCodes[group.id];
          return (
            <div key={group.id} className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#2137D6]" />
                    <span className="font-bold text-[#1E293B]">{group.name}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.courses.map((c) => (
                      <span key={c.id} className="text-xs px-2 py-1 rounded-full bg-blue-50 text-blue-700">{c.title}</span>
                    ))}
                  </div>
                  <div className="text-xs text-[#64748B]">
                    {L(`${group.codes_count} كود، اتستخدم منهم ${group.used_count}`, `${group.codes_count} codes, ${group.used_count} used`)}
                    {group.created_by ? ` · ${L('عملها', 'by')} ${group.created_by}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {canEdit && (
                    <button type="button" onClick={() => setEditing(group)} className="p-2 rounded-lg text-[#64748B] hover:bg-slate-100" title={L('تعديل', 'Edit')}>
                      <Pencil className="w-4 h-4" />
                    </button>
                  )}
                  {canDelete && (
                    <button type="button" onClick={() => setDeleting(group)} className="p-2 rounded-lg text-red-500 hover:bg-red-50" title={L('حذف', 'Delete')}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canCreate && (
                  <>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={counts[group.id] ?? 10}
                      onChange={(e) => setCounts((s) => ({ ...s, [group.id]: Number(e.target.value) }))}
                      className="w-24 px-3 py-2 border border-[#E2E8F0] rounded-xl text-sm"
                      aria-label={L('عدد الأكواد', 'Number of codes')}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => generate(group)}
                      className="flex items-center gap-2 px-4 py-2 bg-[#2137D6] text-white text-sm font-medium rounded-xl hover:bg-[#1a2bb0] disabled:opacity-60"
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                      {L('اعمل أكواد ونزّلها Excel', 'Generate and download Excel')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => showCodes(group)}
                  className="flex items-center gap-2 px-4 py-2 border border-[#E2E8F0] text-[#1E293B] text-sm font-medium rounded-xl hover:bg-slate-50"
                >
                  {list ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  {list ? L('إخفاء الأكواد', 'Hide codes') : L('عرض الأكواد', 'Show codes')}
                </button>
                {Array.isArray(list) && list.length > 0 && (
                  <button
                    type="button"
                    onClick={() => downloadAll(group)}
                    className="flex items-center gap-2 px-4 py-2 border border-[#E2E8F0] text-[#1E293B] text-sm font-medium rounded-xl hover:bg-slate-50"
                  >
                    <Download className="w-4 h-4" />
                    {L('تنزيل كل الأكواد', 'Download all codes')}
                  </button>
                )}
              </div>

              {list === 'loading' && <div className="py-4 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#2137D6]" /></div>}
              {Array.isArray(list) && (
                list.length === 0 ? (
                  <div className="text-sm text-[#64748B]">{L('لسه مفيش أكواد في المجموعة دي.', 'No codes in this group yet.')}</div>
                ) : (
                  <div className="overflow-x-auto border border-[#F1F5F9] rounded-xl max-h-96 overflow-y-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[#F8FAFC] text-[#475569] sticky top-0">
                        <tr>
                          <th className="px-3 py-2 text-start font-semibold">{L('الكود', 'Code')}</th>
                          <th className="px-3 py-2 text-start font-semibold">{L('الحالة', 'Status')}</th>
                          <th className="px-3 py-2 text-start font-semibold">{L('الطالب', 'Student')}</th>
                          <th className="px-3 py-2 text-start font-semibold">{L('المادة اللي اتفتحت', 'Subject opened')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((c) => (
                          <tr key={c.id} className="border-t border-[#F1F5F9]">
                            <td className="px-3 py-2 font-mono" dir="ltr">{c.code}</td>
                            <td className="px-3 py-2">
                              <span className={`text-xs px-2 py-0.5 rounded-full ${c.is_used ? 'bg-slate-100 text-slate-600' : 'bg-green-100 text-green-700'}`}>
                                {c.is_used ? L('اتستخدم', 'Used') : L('متاح', 'Available')}
                              </span>
                            </td>
                            <td className="px-3 py-2">{c.used_by ? `${c.used_by.name}${c.used_by.phone ? ` (${c.used_by.phone})` : ''}` : '-'}</td>
                            <td className="px-3 py-2">{c.opened_course?.title ?? '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          );
        })
      )}

      <DeleteModal
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        isLoading={busy}
        title={L('حذف المجموعة', 'Delete group')}
        description={L(
          `هتتمسح المجموعة «${deleting?.name ?? ''}» وكل أكوادها. لو فيه كود اتستخدم منها، مش هينفع تتمسح.`,
          `The group "${deleting?.name ?? ''}" and all its codes will be deleted. A group with used codes cannot be deleted.`,
        )}
        cancelLabel={L('إلغاء', 'Cancel')}
      />
    </div>
  );
}

function GroupForm({
  L,
  courses,
  group,
  onCancel,
  onSaved,
  errorText,
}: {
  L: (a: string, e: string) => string;
  courses: { id: number; title: string }[];
  group: CodeGroup | null;
  onCancel: () => void;
  onSaved: (g: CodeGroup) => void;
  errorText: (e: unknown) => string;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [picked, setPicked] = useState<number[]>(group?.courses.map((c) => c.id) ?? []);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Subjects already in the group stay listed even if the subjects list did not include them.
  const all = useMemo(() => {
    const map = new Map(courses.map((c) => [c.id, c]));
    group?.courses.forEach((c) => { if (!map.has(c.id)) map.set(c.id, c); });
    return [...map.values()];
  }, [courses, group]);
  const shown = all.filter((c) => c.title.toLowerCase().includes(search.trim().toLowerCase()));

  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const save = async () => {
    if (!name.trim()) { toast.error(L('اكتب اسم المجموعة.', 'Enter a group name.')); return; }
    if (picked.length === 0) { toast.error(L('اختار مادة واحدة على الأقل.', 'Pick at least one subject.')); return; }
    setSaving(true);
    try {
      const body = { name: name.trim(), course_ids: picked };
      const res = group ? await codeGroupsApi.update(group.id, body) : await codeGroupsApi.create(body);
      toast.success(L('المجموعة اتحفظت', 'Group saved'));
      onSaved(res.data);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border-2 border-[#2137D6]/30 rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h4 className="font-bold text-[#1E293B]">{group ? L('تعديل المجموعة', 'Edit group') : L('مجموعة جديدة', 'New group')}</h4>
        <button type="button" onClick={onCancel} className="p-1.5 rounded-lg text-[#64748B] hover:bg-slate-100"><X className="w-4 h-4" /></button>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-bold text-[#475569]">{L('اسم المجموعة', 'Group name')}</span>
        <input
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          placeholder={L('مثلاً: مواد الترم الأول', 'e.g. First term subjects')}
          className="px-3 py-2.5 border border-[#E2E8F0] rounded-xl text-sm"
        />
      </label>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-bold text-[#475569]">
          {L('المواد اللي الأكواد تفتحها', 'Subjects the codes can open')} ({picked.length})
        </span>
        <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[#F1F5F9] bg-[#F8FAFC]/50">
            <Search className="w-4 h-4 text-[#94A3B8]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={L('دوّر على مادة...', 'Search subjects...')}
              className="w-full bg-transparent text-sm focus:outline-none"
            />
          </div>
          <div className="max-h-64 overflow-y-auto p-2 flex flex-col gap-1">
            {shown.length === 0 ? (
              <div className="py-6 text-center text-sm text-[#64748B]">{L('مفيش مواد.', 'No subjects.')}</div>
            ) : (
              shown.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggle(c.id)}
                    className={`flex items-center gap-2 text-start px-3 py-2 rounded-lg text-sm ${on ? 'bg-[#2137D6]/10 text-[#2137D6] font-medium' : 'hover:bg-slate-50 text-[#1E293B]'}`}
                  >
                    <span className={`w-4 h-4 rounded border flex items-center justify-center ${on ? 'bg-[#2137D6] border-[#2137D6]' : 'border-[#CBD5E1]'}`}>
                      {on && <Check className="w-3 h-3 text-white" />}
                    </span>
                    {c.title}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-4 py-2.5 border border-[#E2E8F0] rounded-xl text-sm">{L('إلغاء', 'Cancel')}</button>
        <button
          type="button"
          disabled={saving}
          onClick={save}
          className="flex items-center gap-2 px-5 py-2.5 bg-[#2137D6] text-white text-sm font-medium rounded-xl disabled:opacity-60"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          {L('حفظ', 'Save')}
        </button>
      </div>
    </div>
  );
}

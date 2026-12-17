'use client';

import React, { useState, useEffect } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { Power, Search, Plus, ChevronDown, Loader2, Trash2, Copy, CheckCircle, List, UserPlus, History, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useDebounce } from 'use-debounce';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { SearchFilter } from '@/src/components/admin/SearchFilter';
import { DataTable, Column, Pagination } from '@/src/components/ui/DataTable';
import { DeleteModal } from '@/src/components/ui/DeleteModal';
import { useCodes, usePaginatedCodes, useDeleteCode, useActivateCode } from '@/src/hooks';
import { useStudents, useRemoveStudentActivation } from '@/src/hooks/useStudents';
import { useDepartments } from '@/src/hooks/useDepartments';
import { useCourses } from '@/src/hooks/useCourses';
import { useChapters } from '@/src/hooks/useChapters';
import { useLibraries } from '@/src/hooks/useLibraries';
import { useLiveRooms } from '@/src/hooks/useLiveRooms';
import { useQuizzes } from '@/src/hooks/useQuizzes';
import type { Code, Student, Course, Chapter, Library, LiveRoom, Quiz, ActivateCodeRequest } from '@/src/types';
import toast from 'react-hot-toast';
import { KeyRound as SharedCodesIcon } from 'lucide-react';
import { SharedCodesTab } from '@/src/components/admin/SharedCodesTab';
import { useQuery } from '@tanstack/react-query';
import { api, codeGroupsApi } from '@/src/lib/api';
import { useTx } from '@/src/lib/ui-text';
import { useAuthStore } from '@/src/stores/authStore';
import { can } from '@/src/lib/permissions';

type TabType = 'codes' | 'assign' | 'history' | 'shared';

export default function ActivationPage() {
  const tx = useTx();
  const ar = useLocale() === 'ar';
  const permUser = useAuthStore((state) => state.user);
  const canCreate = can(permUser, 'codes.create');
  const canEdit = can(permUser, 'codes.edit');
  const canDelete = can(permUser, 'codes.delete');
  const t = useTranslations();
  const [activeTab, setActiveTab] = useState<TabType>('codes');
  const [newSharedGroup, setNewSharedGroup] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('All Types');
  const [statusFilter, setStatusFilter] = useState('All');
  const [itemFilter, setItemFilter] = useState('All Items');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [selectedCode, setSelectedCode] = useState<Code | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  // Bulk delete: ids ticked in the codes table (kept while moving between pages)
  const [bulkIds, setBulkIds] = useState<Set<string>>(new Set());
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Assign tab states
  const [selectedStudent, setSelectedStudent] = useState('');
  const [selectedCodeId, setSelectedCodeId] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [debouncedAssignSearch] = useDebounce(studentSearch, 500);
  const [assignPage, setAssignPage] = useState(1);
  const [codeSearch, setCodeSearch] = useState('');
  const [assignSuccessMessage, setAssignSuccessMessage] = useState('');

  // History tab states
  const [historyStudentSearch, setHistoryStudentSearch] = useState('');
  const [debouncedHistorySearch] = useDebounce(historyStudentSearch, 500);
  const [historyPage, setHistoryPage] = useState(1);
  const [selectedHistoryStudent, setSelectedHistoryStudent] = useState<Student | null>(null);
  const [removingCodeId, setRemovingCodeId] = useState<string | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, typeFilter, statusFilter, itemFilter]);

  const codeableTypeMap: Record<string, string> = {
    'Course': 'App\\Models\\Course',
    'Chapter': 'App\\Models\\Chapter',
    'Library': 'App\\Models\\Library',
    'Live Room': 'App\\Models\\LiveRoom',
    'Quiz': 'App\\Models\\Quiz',
    'Department': 'App\\Models\\Department',
    'Shared code': 'App\\Models\\CodeGroup',
    // Every code that is not a shared one (the server reads 'individual')
    'Individual codes': 'individual',
  };

  const mappedTypeFilter = typeFilter !== 'All Types' ? codeableTypeMap[typeFilter] : undefined;

  const { data: paginatedResponse, isLoading: isLoadingPaginated, refetch: refetchPaginated } = usePaginatedCodes({
    page: currentPage,
    per_page: itemsPerPage,
    search: searchQuery || undefined,
    codeable_type: mappedTypeFilter,
    codeable_id: itemFilter !== 'All Items' ? itemFilter : undefined,
    is_used: statusFilter === 'Used' ? 1 : statusFilter === 'Available' ? 0 : undefined,
  });

  const { data: codes, isLoading, error, refetch } = useCodes();
  const { mutate: deleteCode, isLoading: isDeleting } = useDeleteCode();
  const { mutateAsync: activateCode, isLoading: isAssigning } = useActivateCode();
  const { data: assignStudentsRes, isLoading: isLoadingAssignStudents } = useStudents(
    { page: assignPage, search: debouncedAssignSearch, per_page: 5 },
    { enabled: activeTab === 'assign' }
  );

  const { data: historyStudentsRes, isLoading: isLoadingHistoryStudents } = useStudents(
    { page: historyPage, search: debouncedHistorySearch, per_page: 5 },
    { enabled: activeTab === 'history' }
  );

  const { mutateAsync: removeStudentActivation } = useRemoveStudentActivation();

  const currentHistoryStudent = selectedHistoryStudent
    ? (historyStudentsRes?.data || []).find((s: Student) => s.id === selectedHistoryStudent.id) || selectedHistoryStudent
    : null;
  const { data: courses } = useCourses();
  const { data: chapters } = useChapters();
  const { data: libraries } = useLibraries();
  const { data: liveRooms } = useLiveRooms();
  const { data: quizzes } = useQuizzes();
  const { data: departments } = useDepartments();

  const handleDelete = (code: Code) => {
    setSelectedCode(code);
    setDeleteModalOpen(true);
  };

  // Keep deleting/refetching logic same, but use refetchPaginated for DataTable
  const handleConfirmDelete = async () => {
    if (!selectedCode) return;

    try {
      await deleteCode(parseInt(selectedCode.id));
      setDeleteModalOpen(false);
      setSelectedCode(null);
      refetchPaginated();
      refetch();
    } catch {
      // Error handled by hook
    }
  };

  const pageCodeIds = (paginatedResponse?.data || []).map((code) => String(code.id));
  const allPageTicked = pageCodeIds.length > 0 && pageCodeIds.every((id) => bulkIds.has(id));
  const toggleBulk = (id: string) =>
    setBulkIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleBulkPage = () =>
    setBulkIds((prev) => {
      const next = new Set(prev);
      pageCodeIds.forEach((id) => (allPageTicked ? next.delete(id) : next.add(id)));
      return next;
    });

  const handleConfirmBulkDelete = async () => {
    const ids = [...bulkIds].map((id) => parseInt(id)).filter((id) => Number.isFinite(id));
    if (!ids.length) return;
    setIsBulkDeleting(true);
    try {
      let deleted = 0;
      // The server takes at most 500 ids per request
      for (let i = 0; i < ids.length; i += 500) {
        const res = await api.codes.bulkDelete(ids.slice(i, i + 500));
        deleted += res.deleted_count ?? 0;
      }
      toast.success(ar ? `تم حذف ${deleted} كود` : `${deleted} codes deleted`);
      setBulkIds(new Set());
      setBulkModalOpen(false);
    } catch {
      toast.error(ar ? 'ما قدرناش نحذف الأكواد المحددة. جرّب تاني.' : 'Could not delete the selected codes. Try again.');
    } finally {
      setIsBulkDeleting(false);
      refetchPaginated();
      refetch();
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    toast.success(t('activation.messages.codeCopied'));
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !selectedCodeId) {
      toast.error(t('activation.messages.selectStudentAndCode'));
      return;
    }

    const code = codes?.find((c) => c.id === selectedCodeId);
    if (!code) {
      toast.error(t('activation.messages.codeNotFound'));
      return;
    }

    try {
      const itemType: 'course' | 'chapter' | 'library' | 'department' | 'quiz' | 'live_room' =
        code.attributes.codeable_type === 'App\\Models\\Course'
          ? 'course'
          : code.attributes.codeable_type === 'App\\Models\\Chapter'
            ? 'chapter'
            : code.attributes.codeable_type === 'App\\Models\\Department'
              ? 'department'
              : code.attributes.codeable_type === 'App\\Models\\Quiz'
                ? 'quiz'
                : code.attributes.codeable_type === 'App\\Models\\LiveRoom'
                  ? 'live_room'
                  : 'library';
      await activateCode({
        code: code.attributes.code,
        item_id: code.attributes.codeable_id,
        item_type: itemType,
        user_id: selectedStudent,
      });
      const student = assignStudentsRes?.data?.find((s: Student) => s.id === selectedStudent);
      setAssignSuccessMessage(`Code "${code.attributes.code}" successfully assigned to ${student?.attributes.first_name || ''} ${student?.attributes.last_name || 'student'}!`);
      toast.success(t('activation.messages.codeAssigned'));
      setSelectedStudent('');
      setSelectedCodeId('');
      setTimeout(() => setAssignSuccessMessage(''), 5000);
    } catch {
      // Error handled by hook
    }
  };

  const getTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      'App\\Models\\Course': t('activation.types.course'),
      'App\\Models\\Chapter': t('activation.types.chapter'),
      'App\\Models\\Library': t('activation.types.library'),
      'App\\Models\\LiveRoom': t('activation.types.liveRoom'),
      'App\\Models\\Quiz': t('activation.types.quiz'),
      'App\\Models\\Department': t('activation.types.department'),
      'App\\Models\\CodeGroup': tx('Shared code'),
    };
    return labels[type] || type;
  };

  const getTypeColor = (type: string) => {
    const colors: Record<string, string> = {
      'App\\Models\\Course': 'bg-blue-100 text-blue-700',
      'App\\Models\\Chapter': 'bg-green-100 text-green-700',
      'App\\Models\\Library': 'bg-purple-100 text-purple-700',
      'App\\Models\\LiveRoom': 'bg-orange-100 text-orange-700',
      'App\\Models\\Quiz': 'bg-pink-100 text-pink-700',
      'App\\Models\\Department': 'bg-indigo-100 text-indigo-700',
    };
    return colors[type] || 'bg-gray-100 text-gray-700';
  };

  // Shared codes show their group's name (not its number).
  const { data: codeGroups } = useQuery({ queryKey: ['code-groups', 'names'], queryFn: () => codeGroupsApi.list(true).then((res) => res.data), staleTime: 60_000 });

  const getItemName = (type: string, id: number) => {
    let item: Course | Chapter | Library | LiveRoom | Quiz | any | undefined;
    switch (type) {
      case 'App\\Models\\Course':
        item = courses?.find((c: Course) => parseInt(c.id) === id);
        return item?.attributes.title || `Course #${id}`;
      case 'App\\Models\\Chapter':
        item = chapters?.find((c: Chapter) => parseInt(c.id) === id);
        return item?.attributes.title || `Chapter #${id}`;
      case 'App\\Models\\Library':
        item = libraries?.find((l: Library) => parseInt(l.id) === id);
        return item?.attributes.title || `Library #${id}`;
      case 'App\\Models\\LiveRoom':
        item = liveRooms?.find((lr: LiveRoom) => parseInt(lr.id) === id);
        return item?.attributes.title || `Live Room #${id}`;
      case 'App\\Models\\Quiz':
        item = quizzes?.find((q: Quiz) => parseInt(q.id) === id);
        return item?.attributes.title || `Quiz #${id}`;
      case 'App\\Models\\Department':
        item = departments?.find((d: any) => parseInt(d.id) === id);
        return item?.attributes?.name || `Department #${id}`;
      case 'App\\Models\\CodeGroup':
        return codeGroups?.find((g) => Number(g.id) === Number(id))?.name || `${tx('Shared code')} #${id}`;
      default:
        return `Item #${id}`;
    }
  };

  const getItemOptions = () => {
    if (typeFilter === 'All Types') return [];

    switch (typeFilter) {
      case 'Course':
        return courses?.map((c) => ({ value: c.id, label: c.attributes.title })) || [];
      case 'Chapter':
        return chapters?.map((c) => ({ value: c.id, label: c.attributes.title })) || [];
      case 'Library':
        return libraries?.map((l) => ({ value: l.id, label: l.attributes.title })) || [];
      case 'Live Room':
        return liveRooms?.map((lr) => ({ value: lr.id, label: lr.attributes.title })) || [];
      case 'Quiz':
        return quizzes?.map((q) => ({ value: q.id, label: q.attributes.title })) || [];
      case 'Department':
        return departments?.map((d: any) => ({ value: d.id, label: d.attributes.name })) || [];
      case 'Shared code':
        return codeGroups?.map((g) => ({ value: String(g.id), label: g.archived ? `${g.name} (${ar ? 'محذوفة' : 'deleted'})` : g.name })) || [];
      default:
        return [];
    }
  };

  const filteredCodes = codes?.filter((code) => {
    const matchesSearch = code.attributes.code.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === 'All Types' || (typeFilter === 'Individual codes' ? code.attributes.codeable_type !== 'App\\Models\\CodeGroup' : code.attributes.codeable_type === codeableTypeMap[typeFilter]);
    const matchesStatus = statusFilter === 'All' ||
      (statusFilter === 'Used' && code.attributes.is_used) ||
      (statusFilter === 'Available' && !code.attributes.is_used);
    const matchesItem = itemFilter === 'All Items' ||
      (code.attributes.codeable_id.toString() === itemFilter && code.attributes.codeable_type === codeableTypeMap[typeFilter]);
    return matchesSearch && matchesType && matchesStatus && matchesItem;
  }) || [];

  const columns: Column<Code>[] = [
    ...(canDelete
      ? [{
          key: 'select',
          header: (
            <input
              type="checkbox"
              checked={allPageTicked}
              onChange={toggleBulkPage}
              aria-label={ar ? 'تحديد كل أكواد الصفحة' : 'Select all codes on this page'}
              className="h-4 w-4 cursor-pointer accent-[#2137D6]"
            />
          ),
          width: '48px',
          render: (item: Code) => (
            <input
              type="checkbox"
              checked={bulkIds.has(String(item.id))}
              onChange={() => toggleBulk(String(item.id))}
              aria-label={ar ? 'تحديد الكود' : 'Select code'}
              className="h-4 w-4 cursor-pointer accent-[#2137D6]"
            />
          ),
        } as Column<Code>]
      : []),
    {
      key: 'created_at',
      header: t('activation.columns.created'),
      render: (item) =>
        item.attributes.created_at
          ? new Date(item.attributes.created_at).toLocaleDateString()
          : '-',
    },
    {
      key: 'type',
      header: t('activation.columns.type'),
      render: (item) => (
        <span className={`inline-flex whitespace-nowrap px-2.5 py-1 rounded-full text-xs font-medium ${getTypeColor(item.attributes.codeable_type)}`}>
          {getTypeLabel(item.attributes.codeable_type)}
        </span>
      ),
    },
    {
      key: 'item',
      header: t('activation.columns.item'),
      render: (item) => (
        <div className="flex flex-col">
          <span className="text-sm font-medium text-[#1E293B] line-clamp-2 max-w-[220px]">
            {getItemName(item.attributes.codeable_type, item.attributes.codeable_id)}
          </span>
          <span className="text-xs text-[#94A3B8]">ID: {item.attributes.codeable_id}</span>
        </div>
      ),
    },
    {
      key: 'is_used',
      header: t('activation.columns.status'),
      render: (item) => (
        <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${item.attributes.is_used
          ? 'bg-red-100 text-red-700'
          : 'bg-green-100 text-green-700'
          }`}>
          {item.attributes.is_used ? t('activation.status.used') : t('activation.status.available')}
        </span>
      ),
    },
    {
      key: 'used_by',
      header: t('activation.columns.usedBy'),
      render: (item) => {
        if (!item.attributes.is_used || !item.attributes.used_by) return '-';
        const who = item.attributes.used_by;
        const name = `${who.first_name || ''} ${who.last_name || ''}`.trim() || '-';
        // The name opens the student's account; their phone sits under it.
        return (
          <div className="flex flex-col">
            <Link href={`/students/${who.id}`} className="text-[#2137D6] hover:underline font-medium">{name}</Link>
            {who.phone && <span className="text-xs text-[#94A3B8]" dir="ltr">{who.phone}</span>}
          </div>
        );
      },
    },
    {
      key: 'opened_course',
      header: tx('Subject used'),
      render: (item) => item.attributes.opened_course?.title
        ? <span className="line-clamp-2 max-w-[240px]" title={item.attributes.opened_course.title}>{item.attributes.opened_course.title}</span>
        : '-',
    },
    {
      key: 'used_at',
      header: tx('Used on'),
      render: (item) => {
        if (!item.attributes.used_at) return '-';
        const at = new Date(item.attributes.used_at);
        return (
          <div className="flex flex-col whitespace-nowrap">
            <span>{at.toLocaleDateString()}</span>
            <span className="text-xs text-[#94A3B8]" dir="ltr">{at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
          </div>
        );
      },
    },
    {
      key: 'code',
      header: t('activation.columns.code'),
      render: (item) => (
        <div className="group flex items-center gap-2">
          <span className="font-mono font-medium text-[#1E293B] hidden group-hover:inline">{item.attributes.code}</span>
          <span className="font-mono text-[#94A3B8] tracking-widest group-hover:hidden" aria-hidden="true">••••••••</span>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleCopyCode(item.attributes.code);
            }}
            className="p-1 hover:bg-[#EEF2FF] rounded transition-colors"
            title={t('activation.actions.copyCode')}
          >
            {copiedCode === item.attributes.code ? (
              <CheckCircle className="w-4 h-4 text-green-500" />
            ) : (
              <Copy className="w-4 h-4 text-[#64748B]" />
            )}
          </button>
        </div>
      ),
    },
  ];

  if (error) {
    return (
      <div className="flex flex-col gap-8 pb-12">
        <AdminPageHeader
          title={t('activation.pageTitle')}
          description={t('activation.pageDescription')}
          actionLabel={canCreate ? t('activation.generateCodes') : undefined}
          actionHref={canCreate ? '/activation/generate' : undefined}
        />
        <div className="bg-red-50 border border-red-200 rounded-xl p-8 text-center">
          <p className="text-red-600">{t('activation.messages.loadError')}: {error}</p>
          <button
            onClick={refetch}
            className="mt-4 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  const filteredStudents = assignStudentsRes?.data || [];
  const filteredHistoryStudents = historyStudentsRes?.data || [];

  return (
    <div className="flex flex-col gap-8 pb-12">
      <AdminPageHeader
        title={t('activation.pageTitle')}
        description={t('activation.pageDescription')}
      />

      {/* The tabs and the search stay on top while the list scrolls under them. */}
      <div className="sticky -top-4 md:-top-8 lg:-top-12 z-20 -mx-4 px-4 md:-mx-8 md:px-8 lg:-mx-12 lg:px-12 -mt-4 pt-4 pb-3 flex flex-col gap-4 bg-[#F4F6FD]/95 backdrop-blur">
      {/* Tabs, with the add buttons at the far end so they stay in view with the tabs. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E8F0]">
        <button
          onClick={() => setActiveTab('codes')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-all border-b-2 ${activeTab === 'codes'
            ? 'border-[#2137D6] text-[#2137D6]'
            : 'border-transparent text-[#64748B] hover:text-[#1E293B]'
            }`}
        >
          <List className="w-4 h-4" />
          {t('activation.tabs.allCodes')}
        </button>
        <button
          onClick={() => setActiveTab('assign')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-all border-b-2 ${activeTab === 'assign'
            ? 'border-[#2137D6] text-[#2137D6]'
            : 'border-transparent text-[#64748B] hover:text-[#1E293B]'
            }`}
        >
          <UserPlus className="w-4 h-4" />
          {t('activation.tabs.assignToUser')}
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-all border-b-2 ${activeTab === 'history'
            ? 'border-[#2137D6] text-[#2137D6]'
            : 'border-transparent text-[#64748B] hover:text-[#1E293B]'
            }`}
        >
          <History className="w-4 h-4" />
          {t('activation.tabs.studentHistory')}
        </button>
        <button
          onClick={() => setActiveTab('shared')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-all border-b-2 ${activeTab === 'shared'
            ? 'border-[#2137D6] text-[#2137D6]'
            : 'border-transparent text-[#64748B] hover:text-[#1E293B]'
            }`}
        >
          <SharedCodesIcon className="w-4 h-4" />
          {tx('Shared codes')}
        </button>
        <div className="ms-auto flex items-center gap-2 py-1.5">
          {/* On the shared codes tab, its new-group button sits here too. */}
          {activeTab === 'shared' && canCreate && (
            <button
              type="button"
              onClick={() => setNewSharedGroup((n) => n + 1)}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-blue-200"
            >
              <Plus className="w-4 h-4" />
              {tx('New group')}
            </button>
          )}
          {/* On the assign tab, its button sits here too (it submits the form below). */}
          {activeTab === 'assign' && (
              <button
                type="submit"
                form="assign-form"
                disabled={isAssigning || !selectedStudent || !selectedCodeId}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-blue-200 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isAssigning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t('activation.actions.assigning')}
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    {t('activation.actions.assign')}
                  </>
                )}
              </button>
          )}
            {canCreate && (
              <>
                  <Link href={'/activation/generate'} className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all bg-[#2137D6] hover:bg-[#1a2bb3] text-white shadow-lg shadow-blue-200">
                    <Plus className="w-4 h-4" />
                    {tx('Single codes')}
                  </Link>
                  <button
                    type="button"
                    onClick={() => { setActiveTab('shared'); setNewSharedGroup((n) => n + 1); }}
                    className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all bg-white border-2 border-[#2137D6] text-[#2137D6] hover:bg-[#EEF2FF]"
                  >
                    <SharedCodesIcon className="w-4 h-4" />
                    {tx('Shared codes')}
                  </button>
              </>
            )}
        </div>
      </div>
      {activeTab === 'codes' && (
          <SearchFilter
            searchPlaceholder={t('activation.filters.searchPlaceholder')}
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            filters={[
              {
                key: 'type',
                label: t('activation.types.allTypes'),
                options: [
                  { value: 'Course', label: t('activation.types.course') },
                  { value: 'Chapter', label: t('activation.types.chapter') },
                  { value: 'Library', label: t('activation.types.library') },
                  { value: 'Live Room', label: t('activation.types.liveRoom') },
                  { value: 'Quiz', label: t('activation.types.quiz') },
                  { value: 'Shared code', label: tx('Shared codes') },
                  { value: 'Individual codes', label: tx('Individual codes') },
                ],
                value: typeFilter === 'All Types' ? '' : typeFilter,
                onChange: (val) => {
                  setTypeFilter(val || tx("All Types"));
                  setItemFilter('All Items');
                },
              },
              ...(typeFilter !== 'All Types' && getItemOptions().length > 0 ? [{
                key: 'item',
                label: t('activation.filters.allItems'),
                options: getItemOptions(),
                value: itemFilter === 'All Items' ? '' : itemFilter,
                onChange: (val: string) => setItemFilter(val || tx("All Items")),
              }] : []),
              {
                key: 'status',
                label: t('activation.status.allStatus'),
                options: [
                  { value: 'Used', label: t('activation.status.used') },
                  { value: 'Available', label: t('activation.status.available') },
                ],
                value: statusFilter === 'All' ? '' : statusFilter,
                onChange: (val) => setStatusFilter(val || 'All'),
              },
            ]}
          />
      )}
      </div>

      {activeTab === 'shared' && <SharedCodesTab canCreate={canCreate} canEdit={canEdit} canDelete={canDelete} newGroupSignal={newSharedGroup} />}

      {/* Codes Tab */}
      {activeTab === 'codes' && (
        <>

          {canDelete && bulkIds.size > 0 && (

            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3">

              <span className="text-sm font-bold text-[#991B1B]">

                {ar ? `تم تحديد ${bulkIds.size} كود` : `${bulkIds.size} codes selected`}

              </span>

              <div className="flex items-center gap-2">

                <button

                  type="button"

                  onClick={() => setBulkIds(new Set())}

                  className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-semibold text-[#475569] hover:bg-[#F8FAFC]"

                >

                  {ar ? 'إلغاء التحديد' : 'Clear selection'}

                </button>

                <button

                  type="button"

                  onClick={() => setBulkModalOpen(true)}

                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#EF4444] px-3 py-2 text-sm font-bold text-white hover:bg-[#DC2626]"

                >

                  <Trash2 className="h-4 w-4" />

                  {ar ? 'حذف المحدد' : 'Delete selected'}

                </button>

              </div>

            </div>

          )}

          <DataTable
            data={paginatedResponse?.data || []}
            columns={columns}
            isLoading={isLoadingPaginated}
            keyExtractor={(item) => item.id}
            onDelete={canDelete ? handleDelete : undefined}
            editHref={canEdit ? (item) => `/activation/${item.id}/edit` : undefined}
            emptyMessage={t('activation.messages.noCodesFound')}
          />
          {paginatedResponse?.meta && paginatedResponse.meta.last_page > 1 && (
            <div className="mt-4">
              <Pagination
                currentPage={paginatedResponse.meta.current_page}
                totalPages={paginatedResponse.meta.last_page}
                onPageChange={(page: number) => setCurrentPage(page)}
                totalItems={paginatedResponse.meta.total}
                itemsPerPage={itemsPerPage}
              />
            </div>
          )}
        </>
      )}

      {/* Assign to User Tab */}
      {activeTab === 'assign' && (
        <form id="assign-form" onSubmit={handleAssign} className="flex flex-col gap-6">
          {/* Success Message */}
          {assignSuccessMessage && (
            <div className="flex items-center gap-3 p-4 bg-green-50 border border-green-200 rounded-xl">
              <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0" />
              <p className="text-sm font-medium text-green-800">{assignSuccessMessage}</p>
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          {/* Student Selection */}
          <section className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F1F5F9] bg-[#F8FAFC]/50">
              <h2 className="text-sm font-bold text-[#1E293B] uppercase tracking-wider">{t('activation.sections.selectStudent')}</h2>
            </div>
            <div className="p-6 flex flex-col gap-4">
              <div className="relative">
                <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                <input
                  type="text"
                  placeholder={t('activation.sections.searchStudents')}
                  className="w-full ps-11 pe-4 py-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] focus:ring-opacity-10 transition-all"
                  value={studentSearch}
                  onChange={(e) => {
                    setStudentSearch(e.target.value);
                    setAssignPage(1);
                  }}
                />
              </div>

              <div className="max-h-[440px] overflow-y-auto border border-[#E2E8F0] rounded-xl flex flex-col">
                {isLoadingAssignStudents ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 text-[#2137D6] animate-spin" />
                  </div>
                ) : filteredStudents && filteredStudents.length > 0 ? (
                  <div className="divide-y divide-[#E2E8F0] flex-1">
                    {filteredStudents.map((student: Student) => (
                      <label
                        key={student.id}
                        className={`flex items-center gap-3 p-3 cursor-pointer hover:bg-[#F8FAFC] transition-colors ${selectedStudent === student.id ? 'bg-[#EEF2FF]' : ''
                          }`}
                      >
                        <input
                          type="radio"
                          name="student"
                          value={student.id}
                          checked={selectedStudent === student.id}
                          onChange={(e) => setSelectedStudent(e.target.value)}
                          className="w-4 h-4 text-[#2137D6] focus:ring-[#2137D6]"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-[#1E293B] truncate">
                            {student.attributes.first_name} {student.attributes.last_name}
                          </p>
                          <p className="text-xs text-[#64748B] truncate">
                            {student.attributes.phone ? <span dir="ltr">{student.attributes.phone}</span> : null}
                            {student.attributes.phone && student.attributes.email ? ' · ' : ''}
                            {student.attributes.email}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-[#64748B]">
                    {t('activation.messages.noStudentsFound')}
                  </div>
                )}
              </div>

              {/* Pagination Footer */}
              {assignStudentsRes?.meta && (
                <div className="px-4 py-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl flex items-center justify-between">
                  <p className="text-[13px] text-[#64748B]">
                    {assignStudentsRes.meta.from || 0} - {assignStudentsRes.meta.to || 0} {tx('of')} {assignStudentsRes.meta.total || 0}
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#64748B] hover:bg-white hover:text-[#2137D6] hover:border-[#2137D6] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={assignPage <= 1}
                      onClick={(e) => {
                        e.preventDefault();
                        setAssignPage(assignPage - 1);
                      }}
                    >
                      <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                    </button>
                    <span className="text-[13px] font-medium text-[#1E293B] px-2">{assignPage}</span>
                    <button
                      type="button"
                      className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#64748B] hover:bg-white hover:text-[#2137D6] hover:border-[#2137D6] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={assignPage >= (assignStudentsRes.meta.last_page || 1)}
                      onClick={(e) => {
                        e.preventDefault();
                        setAssignPage(assignPage + 1);
                      }}
                    >
                      <ChevronRight className="w-4 h-4 rtl:rotate-180" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Code Selection */}
          <section className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F1F5F9] bg-[#F8FAFC]/50">
              <h2 className="text-sm font-bold text-[#1E293B] uppercase tracking-wider">{t('activation.sections.selectCode')}</h2>
            </div>
            <div className="p-6">
              {/* Code Search */}
              <div className="mb-4">
                <div className="relative">
                  <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                  <input
                    type="text"
                    placeholder={t('activation.sections.searchCodes')}
                    value={codeSearch}
                    onChange={(e) => setCodeSearch(e.target.value)}
                    className="w-full ps-9 pe-4 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] focus:ring-opacity-10 transition-all"
                  />
                </div>
              </div>

              {isLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-[#2137D6]" />
                </div>
              ) : codes && codes.length > 0 ? (
                (() => {
                  const availableCodes = codes.filter((code) => !code.attributes.is_used);
                  const filteredCodes = availableCodes.filter((code) =>
                    code.attributes.code.toLowerCase().includes(codeSearch.toLowerCase())
                  );
                  return filteredCodes.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-3 max-h-[520px] overflow-y-auto">
                      {filteredCodes.map((code) => (
                        <label
                          key={code.id}
                          className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-all ${selectedCodeId === code.id
                            ? 'border-[#2137D6] bg-[#EEF2FF]'
                            : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
                            }`}
                        >
                          <input
                            type="radio"
                            name="code"
                            value={code.id}
                            checked={selectedCodeId === code.id}
                            onChange={(e) => setSelectedCodeId(e.target.value)}
                            className="w-4 h-4 text-[#2137D6] focus:ring-[#2137D6]"
                          />
                          <div className="flex-1">
                            <p className="font-mono font-medium text-[#1E293B]">{code.attributes.code}</p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${code.attributes.codeable_type === 'App\\Models\\Course'
                                ? 'bg-blue-100 text-blue-700'
                                : code.attributes.codeable_type === 'App\\Models\\Chapter'
                                  ? 'bg-green-100 text-green-700'
                                  : 'bg-purple-100 text-purple-700'
                                }`}>
                                {getTypeLabel(code.attributes.codeable_type)}
                              </span>
                              <span className="text-xs text-[#64748B] truncate min-w-0">
                                {getItemName(code.attributes.codeable_type, code.attributes.codeable_id)}
                              </span>
                            </div>
                          </div>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-[#64748B]">
                      {availableCodes.length === 0 ? (
                        <>
                          {t('activation.messages.noAvailableCodes')}{' '}
                          <Link href="/activation/generate" className="text-[#2137D6] hover:underline">{t('activation.messages.generateNewCodes')}</Link>
                        </>
                      ) : (
                        <>
                          {t('activation.messages.noCodesMatchSearch')}{' '}
                          <button type="button" onClick={() => setCodeSearch('')} className="text-[#2137D6] hover:underline">{t('activation.messages.clearSearch')}</button>
                        </>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div className="text-center py-8 text-[#64748B]">
                  {t('activation.messages.noCodesAvailable')} <Link href="/activation/generate" className="text-[#2137D6] hover:underline">{t('activation.messages.generateCodesLink')}</Link>
                </div>
              )}
            </div>
          </section>
          </div>

        </form>
      )}

      {/* Student History Tab */}
      {activeTab === 'history' && (
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 items-start">
          {/* Student Selection */}
          <section className="xl:col-span-2 bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F1F5F9] bg-[#F8FAFC]/50">
              <h2 className="text-sm font-bold text-[#1E293B] uppercase tracking-wider">{t('activation.sections.selectStudent')}</h2>
            </div>
            <div className="p-6 flex flex-col gap-4">
              <div className="relative">
                <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                <input
                  type="text"
                  placeholder={t('activation.sections.searchStudents')}
                  className="w-full ps-11 pe-4 py-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] focus:ring-opacity-10 transition-all"
                  value={historyStudentSearch}
                  onChange={(e) => {
                    setHistoryStudentSearch(e.target.value);
                    setHistoryPage(1);
                  }}
                />
              </div>

              <div className="max-h-[440px] overflow-y-auto border border-[#E2E8F0] rounded-xl flex flex-col">
                {isLoadingHistoryStudents ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-[#2137D6]" />
                  </div>
                ) : filteredHistoryStudents && filteredHistoryStudents.length > 0 ? (
                  <div className="divide-y divide-[#E2E8F0] flex-1">
                    {filteredHistoryStudents.map((student: Student) => (
                      <button
                        key={student.id}
                        onClick={() => setSelectedHistoryStudent(student)}
                        className={`flex items-center gap-3 p-3 w-full text-start hover:bg-[#F8FAFC] transition-colors ${selectedHistoryStudent?.id === student.id ? 'bg-[#EEF2FF]' : ''
                          }`}
                      >
                        <div className={`w-2 h-2 rounded-full ${selectedHistoryStudent?.id === student.id ? 'bg-[#2137D6]' : 'bg-[#CBD5E1]'}`} />
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-[#1E293B] truncate">
                            {student.attributes.first_name} {student.attributes.last_name}
                          </p>
                          <p className="text-xs text-[#64748B] truncate">
                            {student.attributes.phone ? <span dir="ltr">{student.attributes.phone}</span> : null}
                            {student.attributes.phone && student.attributes.email ? ' · ' : ''}
                            {student.attributes.email}
                          </p>
                        </div>
                        {(student.attributes.used_codes?.length || 0) > 0 && (
                          <span className="px-2 py-0.5 bg-[#2137D6]/10 text-[#2137D6] text-xs font-medium rounded-full">
                            {student.attributes.used_codes?.length} {t('activation.history.codeCount')}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-[#64748B]">
                    {t('activation.messages.noStudentsFound')}
                  </div>
                )}
              </div>

              {/* Pagination Footer */}
              {historyStudentsRes?.meta && (
                <div className="px-4 py-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl flex items-center justify-between">
                  <p className="text-[13px] text-[#64748B]">
                    {historyStudentsRes.meta.from || 0} - {historyStudentsRes.meta.to || 0} {tx('of')} {historyStudentsRes.meta.total || 0}
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#64748B] hover:bg-white hover:text-[#2137D6] hover:border-[#2137D6] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={historyPage <= 1}
                      onClick={(e) => {
                        e.preventDefault();
                        setHistoryPage(historyPage - 1);
                      }}
                    >
                      <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                    </button>
                    <span className="text-[13px] font-medium text-[#1E293B] px-2">{historyPage}</span>
                    <button
                      type="button"
                      className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#64748B] hover:bg-white hover:text-[#2137D6] hover:border-[#2137D6] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={historyPage >= (historyStudentsRes.meta.last_page || 1)}
                      onClick={(e) => {
                        e.preventDefault();
                        setHistoryPage(historyPage + 1);
                      }}
                    >
                      <ChevronRight className="w-4 h-4 rtl:rotate-180" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Student's Used Codes */}
          {!selectedHistoryStudent && (
            <div className="xl:col-span-3 hidden xl:flex items-center justify-center min-h-[200px] bg-white rounded-2xl border border-dashed border-[#E2E8F0] text-sm text-[#64748B]">
              {tx('Pick a student to see the codes they used')}
            </div>
          )}
          {selectedHistoryStudent && (
            <section className="xl:col-span-3 bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-[#F1F5F9] bg-[#F8FAFC]/50 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#1E293B] uppercase tracking-wider">
                    {selectedHistoryStudent.attributes.first_name} {selectedHistoryStudent.attributes.last_name} - {t('activation.history.usedCodes')}
                  </h2>
                  <p className="text-xs text-[#64748B] mt-1">
                    {selectedHistoryStudent.attributes.used_codes?.length || 0} {t('activation.history.codeCount')}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedHistoryStudent(null)}
                  className="text-xs text-[#64748B] hover:text-[#EF4444]"
                >
                  {t('activation.actions.clearSelection')}
                </button>
              </div>
              <div className="p-6">
                {selectedHistoryStudent.attributes.used_codes && selectedHistoryStudent.attributes.used_codes.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-3">
                    {selectedHistoryStudent.attributes.used_codes.map((code) => (
                      <div
                        key={code.id}
                        className="flex items-center gap-3 p-3 border border-[#E2E8F0] rounded-xl bg-[#F8FAFC]"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-mono font-medium text-[#1E293B]">{code.attributes.code}</p>
                          <div className="flex items-center gap-2 mt-1 min-w-0">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${code.attributes.codeable_type === 'App\Models\Course'
                              ? 'bg-blue-100 text-blue-700'
                              : code.attributes.codeable_type === 'App\Models\Chapter'
                                ? 'bg-green-100 text-green-700'
                                : 'bg-purple-100 text-purple-700'
                              }`}>
                              {getTypeLabel(code.attributes.codeable_type)}
                            </span>
                            <span className="text-xs text-[#64748B] truncate min-w-0">
                              {getItemName(code.attributes.codeable_type, code.attributes.codeable_id)}
                            </span>
                          </div>
                        </div>
                        <span className="px-2 py-1 bg-red-100 text-red-700 text-[10px] font-medium rounded-full">
                          {t('activation.status.used')}
                        </span>
                        <button
                          onClick={() => handleCopyCode(code.attributes.code)}
                          className="p-1.5 hover:bg-[#EEF2FF] rounded-lg transition-colors"
                          title={t('activation.actions.copyCode')}
                        >
                          {copiedCode === code.attributes.code ? (
                            <CheckCircle className="w-4 h-4 text-green-500" />
                          ) : (
                            <Copy className="w-4 h-4 text-[#64748B]" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-[#64748B]">
                    <p>{t('activation.messages.studentNoCodes')}</p>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      <DeleteModal

        isOpen={bulkModalOpen}

        onClose={() => setBulkModalOpen(false)}

        onConfirm={handleConfirmBulkDelete}

        title={ar ? 'حذف الأكواد المحددة' : 'Delete selected codes'}

        description={ar

          ? `هتحذف ${bulkIds.size} كود مرة واحدة. الحذف مالوش رجوع.`

          : `You are about to delete ${bulkIds.size} codes at once. This cannot be undone.`}

        isLoading={isBulkDeleting}

      />

      <DeleteModal
        isOpen={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setSelectedCode(null);
        }}
        onConfirm={handleConfirmDelete}
        title={t('activation.delete.title')}
        itemName={selectedCode?.attributes.code || ''}
        isLoading={isDeleting}
      />
    </div>
  );
}

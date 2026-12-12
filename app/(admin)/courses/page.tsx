'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Plus, Search, ChevronDown, CheckCheck } from 'lucide-react';
import { CourseCard } from '@/components/CourseCard';
import Link from 'next/link';
import { useCourses, useDeleteCourse } from '@/src/hooks/useCourses';
import { CourseCardSkeleton } from '@/src/components/ui/Skeleton';
import type { Course } from '@/src/types';
import toast from 'react-hot-toast';
import { coursesApi } from '@/src/lib/api';
import { useCurrentUser } from '@/src/hooks/useAuth';
import { useStaffScope } from '@/src/hooks/useStaffScope';
import { can, isSupervisor } from '@/src/lib/permissions';

// Helper function to transform API course data to CourseCard props
function transformCourseToCardProps(course: Course, t: (key: string) => string) {
  const attrs = course.attributes;
  // Status: 0 = draft, 1 = active
  const statusMap: { [key: number]: 'ACTIVE' | 'DRAFT' } = {
    0: 'DRAFT',
    1: 'ACTIVE',
  };
  // Approval: 0 = pending, 1 = approved
  const approvalMap: { [key: number]: 'Approved' | 'Pending' | 'Declined' } = {
    0: 'Pending',
    1: 'Approved',
    2: 'Declined',
  };
  return {
    id: parseInt(course.id),
    image: attrs.thumbnail || 'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=800&auto=format&fit=crop&q=60',
    title: attrs.title || t('courses.card.untitled'),
    instructor: attrs.instructor?.data?.attributes?.full_name || t('courses.card.noInstructor'),
    draftedBy: 'drafted_by' in attrs ? [attrs.drafted_by?.first_name, attrs.drafted_by?.last_name].filter(Boolean).join(' ') : undefined,
    center: attrs.category?.data?.attributes?.name
      || attrs.center?.data?.attributes?.name
      || attrs.department?.data?.attributes?.name
      || t('courses.card.noCenter'),
    status: statusMap[attrs.status] || 'DRAFT',
    approval: approvalMap[attrs.approval],
    lectures: attrs.stats?.lectures || 0,
    notes: attrs.stats?.notes || 0,
    exams: attrs.stats?.exams || 0,
  };
}

export default function CoursesPage() {
  const t = useTranslations();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [approvalFilter, setApprovalFilter] = useState('all');
  const { data: courses, isLoading, error, refetch } = useCourses({});
  const { mutate: deleteCourse } = useDeleteCourse();
  const { role, user } = useCurrentUser();
  // Staff assigned to part of the plan add, edit and delete subjects only inside it.
  const { canCourse, canAddCourse } = useStaffScope();
  // The Owner, or a supervisor the Owner gave "approve subjects" (same rule as the API).
  const canReview = role === 'Super Admin' || (isSupervisor(user) && can(user, 'content.approve'));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [approving, setApproving] = useState(false);

  const visibleCourses = useMemo(() => (courses ?? [])
    .filter(course => statusFilter === 'all' || String(course.attributes.status) === statusFilter)
    .filter(course => approvalFilter === 'all' || String(course.attributes.approval) === approvalFilter)
    .filter(course => course.attributes.title.toLowerCase().includes(searchQuery.toLowerCase())),
  [courses, statusFilter, approvalFilter, searchQuery]);
  // Anything not yet approved (pending or declined) can be picked for approval.
  const selectableIds = useMemo(() => visibleCourses.filter(c => c.attributes.approval !== 1).map(c => Number(c.id)), [visibleCourses]);
  const allPendingIds = useMemo(() => (courses ?? []).filter(c => c.attributes.approval === 0).map(c => Number(c.id)), [courses]);
  const allVisibleSelected = selectableIds.length > 0 && selectableIds.every(id => selected.has(id));

  const toggle = (id: number) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected(allVisibleSelected ? new Set() : new Set(selectableIds));

  const approveMany = async (ids: number[]) => {
    if (ids.length === 0 || !confirm(t('courses.bulk.confirm', { count: ids.length }))) return;
    setApproving(true);
    try {
      const { approved } = await coursesApi.approveMany(ids);
      toast.success(t('courses.bulk.done', { count: approved }));
      setSelected(new Set());
      await refetch();
    } catch {
      toast.error(t('courses.bulk.error'));
    } finally {
      setApproving(false);
    }
  };
  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('status');
    if (status === 'draft') setStatusFilter('0');
    if (status === 'active') setStatusFilter('1');
  }, []);

  const handleDelete = async (courseId: number) => {
    if (!confirm(t('courses.deleteConfirm'))) return;
    try {
      await deleteCourse(courseId);
      toast.success(t('courses.deleteSuccess'));
      refetch();
    } catch {
      toast.error(t('courses.deleteError'));
    }
  };

  return (
    <div className="flex flex-col gap-8 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#1E293B]">{t('courses.pageTitle')}</h1>
          <p className="text-sm text-[#64748B] mt-0.5">{t('courses.pageDescription')}</p>
        </div>
        {canAddCourse && <Link
          href="/courses/add"
          className="flex items-center gap-2 px-5 py-2.5 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-blue-200"
        >
          <Plus className="w-4 h-4" />
          {t('courses.createCourse')}
        </Link>}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-[300px] relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
          <input
            type="text"
            placeholder={t('courses.searchPlaceholder')}
            className="w-full pl-11 pr-4 py-2.5 bg-white border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] focus:ring-opacity-10 transition-all placeholder:text-[#94A3B8]"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              className="appearance-none pl-4 pr-10 py-2.5 bg-white border border-[#E2E8F0] rounded-xl text-sm text-[#475569] font-medium focus:outline-none cursor-pointer hover:border-[#CBD5E1] transition-colors"
              value={approvalFilter}
              onChange={(e) => setApprovalFilter(e.target.value)}
            >
              <option value="all">{t('courses.allApprovals')}</option>
              <option value="1">{t('courses.approved')}</option>
              <option value="0">{t('courses.pending')}</option>
              <option value="2">{t('courses.declined')}</option>
            </select>
            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8] pointer-events-none" />
          </div>
          <div className="relative">
            <select
              className="appearance-none pl-4 pr-10 py-2.5 bg-white border border-[#E2E8F0] rounded-xl text-sm text-[#475569] font-medium focus:outline-none cursor-pointer hover:border-[#CBD5E1] transition-colors"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">{t('courses.allStatuses')}</option>
              <option value="1">{t('courses.active')}</option>
              <option value="0">{t('courses.draft')}</option>
            </select>
            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8] pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Bulk approval */}
      {canReview && (selectableIds.length > 0 || allPendingIds.length > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
          <label className="flex items-center gap-2 text-sm font-medium text-[#475569] cursor-pointer select-none">
            <input type="checkbox" className="h-4 w-4 accent-[#2137D6]" checked={allVisibleSelected} disabled={approving || selectableIds.length === 0} onChange={toggleAll} />
            {t('courses.bulk.selectAll')}
          </label>
          <span className="text-sm text-[#64748B]">{t('courses.bulk.selected', { count: selected.size })}</span>
          <div className="ms-auto flex flex-wrap gap-2">
            <button type="button" disabled={approving || selected.size === 0} onClick={() => approveMany([...selected])}
              className="flex items-center gap-2 rounded-xl bg-green-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              <CheckCheck className="h-4 w-4" />
              {t('courses.bulk.approveSelected', { count: selected.size })}
            </button>
            <button type="button" disabled={approving || allPendingIds.length === 0} onClick={() => approveMany(allPendingIds)}
              className="rounded-xl border border-green-700 px-4 py-2 text-sm font-bold text-green-700 disabled:opacity-50">
              {t('courses.bulk.approveAllPending', { count: allPendingIds.length })}
            </button>
          </div>
        </div>
      )}

      {/* Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {isLoading ? (
          <>
            <CourseCardSkeleton />
            <CourseCardSkeleton />
            <CourseCardSkeleton />
            <CourseCardSkeleton />
            <CourseCardSkeleton />
            <CourseCardSkeleton />
          </>
        ) : error ? (
          <div className="col-span-full text-center py-12 text-red-500">
            {t('common.error')}: {error}
          </div>
        ) : courses && courses.length > 0 ? (
          visibleCourses
            .map((course) => {
              const cardProps = transformCourseToCardProps(course, t);
              const selectable = canReview && course.attributes.approval !== 1;
              return (
                <div key={course.id} className="relative">
                {selectable && (
                  <label className="absolute left-3 top-3 z-10 flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-white/95 shadow" title={t('courses.bulk.select')}>
                    <input type="checkbox" className="h-4 w-4 accent-[#2137D6]" aria-label={t('courses.bulk.select')}
                      checked={selected.has(cardProps.id)} disabled={approving} onChange={() => toggle(cardProps.id)} />
                  </label>
                )}
                <CourseCard
                  {...cardProps}
                  onView={() => window.location.href = `/courses/${cardProps.id}`}
                  onEdit={canCourse(cardProps.id) ? () => window.location.href = `/courses/${cardProps.id}/edit` : undefined}
                  onDelete={canCourse(cardProps.id) ? () => handleDelete(cardProps.id) : undefined}
                  onReview={() => window.location.href = `/courses/${cardProps.id}#course-review`}
                />
                </div>
              );
            })
        ) : (
          <div className="col-span-full text-center py-12 text-[#64748B]">
            {t('courses.noCourses')}
          </div>
        )}
      </div>
    </div>
  );
}

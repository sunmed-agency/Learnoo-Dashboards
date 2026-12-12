import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/src/lib/api';
import { useCurrentUser } from './useAuth';

/**
 * A supervisor or teacher assigned to part of the academic plan changes only that part: the server
 * refuses the rest, and this hides add / edit / delete there. Owners and unassigned staff are not
 * limited. Until the assignment has loaded, a supervisor or teacher sees no change buttons.
 */
export function useStaffScope() {
  const { role } = useCurrentUser();
  const staff = role === 'Admin' || role === 'Instructor' || role === 'Doctor';
  const query = useQuery({
    queryKey: ['auth', 'staff-scope'],
    queryFn: () => api.staffScope.mine().then((res) => res.data),
    enabled: staff,
    staleTime: 60_000,
  });

  return useMemo(() => {
    const scope = query.data;
    const pending = staff && query.data === undefined;
    const limited = pending || (staff && scope !== null && scope !== undefined);
    const categories = new Set((scope?.categories ?? []).map(Number));
    const courses = new Set((scope?.courses ?? []).map(Number));
    const lectures = new Set((scope?.lectures ?? []).map(Number));

    const canCategory = (id: number | string | null | undefined) => !limited || (id != null && categories.has(Number(id)));
    const canCourse = (id: number | string | null | undefined) => !limited || (id != null && courses.has(Number(id)));
    const canLecture = (id: number | string | null | undefined, courseId?: number | string | null) =>
      !limited || (id != null && lectures.has(Number(id))) || canCourse(courseId);

    /** For a node of the academic tree, by its id (univ-1, dept-3, course-5, lecture-5-8, chapter-5-8-9, note-2). */
    const canNode = (nodeId: string, noteCourseId?: number | string | null) => {
      if (!limited) return true;
      const [type, ...ids] = nodeId.split('-');
      switch (type) {
        case 'univ': case 'faculty': case 'center': case 'dept': return canCategory(ids[0]);
        case 'course': return canCourse(ids[0]);
        case 'lecture': case 'chapter': return canLecture(ids[1], ids[0]);
        case 'note': return canCourse(noteCourseId);
        default: return false;
      }
    };

    return {
      /** True while this account is kept to an assignment (or it is still loading). */
      limited,
      /** A new university (nothing above it) is never inside an assignment. */
      canAddTopLevel: !limited,
      /** A new subject goes in a branch of the plan this account may change. */
      canAddCourse: !limited || categories.size > 0,
      canCategory,
      canCourse,
      canLecture,
      canNode,
    };
  }, [staff, query.data]);
}

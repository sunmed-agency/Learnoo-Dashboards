"use client";

import PlatformTimetable from '@/src/components/PlatformTimetable';
import { useAuthStore } from '@/src/stores/authStore';
import { can } from '@/src/lib/permissions';

/** Uploading / replacing and deleting schedules are separate permissions for supervisors. */
export default function Page() {
  const user = useAuthStore((state) => state.user);
  return <PlatformTimetable canUpload={can(user, 'schedules.upload')} canDelete={can(user, 'schedules.delete')} />;
}

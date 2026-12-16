"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Navbar from "@/components/student/Navbar";
import Sidebar from "@/components/student/Sidebar";
import StudentNotificationsRuntime from "@/components/student/notifications/StudentNotificationsRuntime";
import { StudentToaster } from "@/components/student/StudentToaster";
import type { CurrentUser } from "@/src/interfaces/current-user.interface";
import type { StudentNotification } from "@/src/types/student-notification";
import { useAuth } from "@/src/stores/authStore";
import AppDownloadLink from "@/src/components/AppDownloadLink";

type StudentLayoutShellProps = {
  locale: string;
  isAcademicProfileComplete: boolean;
  currentUser: CurrentUser | null;
  initialNotifications: StudentNotification[];
  children: React.ReactNode;
};

export default function StudentLayoutShell({
  locale,
  isAcademicProfileComplete,
  currentUser,
  initialNotifications,
  children,
}: StudentLayoutShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  const isCompleteProfilePage = pathname?.includes("/student/complete-profile");

  // Defer client-only auth decisions until after hydration to keep the server /
  // first client render identical. Zustand `persist` rehydrates from cookies on
  // the client synchronously, which would otherwise produce a hydration mismatch
  // (server has no token, client does) and tear down the whole subtree.
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHasMounted(true);
  }, []);

  useEffect(() => {
    if (!hasMounted) return;
    if (isLoading || !isAuthenticated) return;

    if (!isAcademicProfileComplete && !isCompleteProfilePage) {
      router.replace(`/${locale}/student/complete-profile`);
    }
  }, [
    hasMounted,
    isAcademicProfileComplete,
    isCompleteProfilePage,
    isAuthenticated,
    isLoading,
    locale,
    router,
  ]);

  if (!hasMounted || isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)] border-t-transparent" />
      </div>
    );
  }

  // Waiting for redirect effect to fire; show spinner until complete-profile is reached
  if (!isAcademicProfileComplete && !isCompleteProfilePage) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)] border-t-transparent" />
      </div>
    );
  }

  if (isCompleteProfilePage) {
    return (
      <div className="student-theme flex min-h-screen flex-col bg-gray-50">
        <main className="flex flex-1 items-center justify-center px-4 py-8">
          {children}
        </main>
        <AppDownloadLink />
        <StudentToaster />
      </div>
    );
  }

  return (
    <div className="student-theme relative flex min-h-screen bg-gray-50">
      {/* Soft Royal / Coral glow behind the whole student area */}
      <div className="student-bg-art" aria-hidden />

      <Sidebar currentUser={currentUser} />

      <StudentNotificationsRuntime initialNotifications={initialNotifications} />

      <div className="relative z-[1] flex h-dvh min-w-0 flex-1 flex-col overflow-y-auto">
        {currentUser?.support_session && (
          <div dir="rtl" className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 bg-amber-500 px-4 py-2 text-center text-[14px] font-bold text-white shadow">
            <span>وضع الدعم: إنت داخل على حساب {currentUser.full_name || [currentUser.first_name, currentUser.last_name].filter(Boolean).join(" ")} للعرض بس.</span>
            <span className="font-semibold opacity-90">
              مفيش مشاهدات بتتحسب ولا تعديل. الجلسة بتخلص الساعة{" "}
              {new Date(currentUser.support_session.expires_at).toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" })}
            </span>
          </div>
        )}
        <Navbar currentUser={currentUser} />

        <main className="min-w-0 flex-1 px-4 py-4 pb-6 sm:px-5 sm:py-5 lg:px-16 lg:py-5">
          {children}
        </main>
        {/* "Get the app" now lives in the header (StudentAppMenu) instead of a footer on every page */}

        <StudentToaster />
      </div>
    </div>
  );
}

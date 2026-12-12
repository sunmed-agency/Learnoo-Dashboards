"use client";
import { ScheduledCountdown } from "@/components/student/ScheduledCountdown";

import Image from "next/image";
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BookOpen,
  Calendar,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Eye,
  FileText,
  ListOrdered,
  Lock,
  Play,
  Power,
  Radio,
  Tag,
  Target,
  XCircle,
} from "lucide-react";
import { useCourse } from "@/src/hooks/useCourses";
import {
  chapterHasVideo,
  coercePreviewFlag,
  isChapterHiddenFromStudent,
  isStudentChapterPdfVisible,
  isStudentChapterPdfRequiresActivation,
} from "@/src/lib/student-chapter-access";
import { courseIsLocked } from "@/src/lib/student-course-lock";
import {
  quizNeedsReactivationAfterExhaustedAttempts,
  quizRequiresCourseActivationLock,
  readIsPublicMode,
} from "@/src/lib/student-quiz-activation-lock";
import { buildStudentStartExamHref } from "@/src/lib/student-start-exam-href";
import {
  clampPercentage,
  percentageFromScore,
} from "@/src/lib/student-exam-score";
import type { Chapter, Course, Lecture, Note } from "@/src/types";
import StudentCourseNotesTab from "@/components/student/StudentCourseNotesTab";
import StudentCommunityFeed from "@/components/student/community/StudentCommunityFeed";
import { normalizeCoursePosts } from "@/src/lib/normalize-course-posts";
import { normalizeCourseSocialLinks } from "@/src/lib/normalize-social-links";
import StudentCourseLibraryTab from "@/components/student/StudentCourseLibraryTab";
import { StudentCourseActivationModal } from "@/components/student/StudentCourseActivationModal";
import {
  STUDENT_EXAM_CARD_BASE,
  STUDENT_EXAM_GRID,
} from "@/components/student/exams/studentExamCardStyles";
import PdfPreviewModal from "./PdfPreviewModal";
import LiveChapterRow, { LiveRecordingTag } from "@/components/student/LiveChapterRow";

/** Figma-aligned tokens for this page */
const C_PRIMARY = "#2D43D1";
const C_SECTION_BG = "#F8F9FB";

type DetailTab =
  | "lectures"
  | "exams"
  | "notes"
  | "liveSession"
  | "community"
  | "library";

type StudentDetailsT = ReturnType<
  typeof useTranslations<"courses.studentDetails">
>;

type ActivationModalTarget =
  | { mode: "course"; itemId: string; title: string }
  | { mode: "chapter"; itemId: string; title: string }
  | { mode: "quiz"; itemId: string; title: string };

function hasPdfAttachment(ch: Chapter): boolean {
  const atts = ch.attributes.attachments ?? [];
  return atts.some((a) => {
    const ext = a.attributes?.extension?.toLowerCase() ?? "";
    const path = a.attributes?.path?.toLowerCase() ?? "";
    const name = a.attributes?.name?.toLowerCase() ?? "";
    return ext === "pdf" || path.endsWith(".pdf") || name.endsWith(".pdf");
  });
}

function getFirstPdfUrl(ch: Chapter): string | null {
  const atts = ch.attributes.attachments ?? [];
  for (const a of atts) {
    const path = a.attributes?.path;
    if (!path) continue;
    const ext = a.attributes?.extension?.toLowerCase() ?? "";
    const name = a.attributes?.name?.toLowerCase() ?? "";
    if (
      ext === "pdf" ||
      path.toLowerCase().endsWith(".pdf") ||
      name.endsWith(".pdf")
    ) {
      return path;
    }
  }
  return null;
}

function sortedLectures(lectures: Lecture[] | undefined): Lecture[] {
  if (!lectures?.length) return [];
  return [...lectures]
    .sort(
      (a, b) => (a.attributes.order ?? 0) - (b.attributes.order ?? 0),
    );
}

function detailTabFromSearchParams(searchParams: URLSearchParams): DetailTab {
  const q = searchParams.get("tab");
  if (
    q === "lectures" ||
    q === "exams" ||
    q === "notes" ||
    q === "liveSession" ||
    q === "community" ||
    q === "library"
  ) {
    return q;
  }
  return "lectures";
}

function normalizeExamStatusToken(status: unknown): string {
  return String(status ?? "")
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, "_");
}

/** CASE 1: exam locked until course is activated (overrides status, including `active`). */
function examRequiresCourseActivation(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
  lockedCourse: boolean,
): boolean {
  const attrs = exam?.attributes as Record<string, unknown> | undefined;
  if (!lockedCourse) {
    const mode = readIsPublicMode(attrs);
    if (mode === 'included') return false;
  }
  return quizRequiresCourseActivationLock(attrs);
}

/** Buckets for student exam UI. `null` = hide (e.g. draft). */
type StudentExamBucket =
  | "active"
  | "upcoming"
  | "completed"
  | "locked"
  | "expired";

function classifyExamBucket(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
  lockedCourse: boolean,
): StudentExamBucket | null {
  const s = normalizeExamStatusToken(exam?.attributes?.status);

  if (s === "draft") return null;

  if (examRequiresCourseActivation(exam, lockedCourse)) return "locked";

  const rawAttrs = (exam?.attributes ?? {}) as Record<string, unknown>;
  const startRaw = rawAttrs.start_time;
  const endRaw = rawAttrs.end_time;
  const startTs =
    typeof startRaw === "string" && startRaw.trim()
      ? new Date(startRaw).getTime()
      : NaN;
  const endTs =
    typeof endRaw === "string" && endRaw.trim()
      ? new Date(endRaw).getTime()
      : NaN;
  const now = Date.now();

  const completed = [
    "completed",
    "complete",
    "finished",
    "done",
    "submitted",
    "graded",
    "passed",
    "failed",
  ];
  if (completed.includes(s)) return "completed";

  if (s.includes("complete") || s.includes("finish") || s.includes("graded"))
    return "completed";

  if (!Number.isNaN(endTs) && endTs < now) {
    return "expired";
  }

  // Align with student Exams hub (`classifyHubQuizRow`): `active` still respects start window.
  if (s === "active") {
    if (!Number.isNaN(startTs) && startTs > now) return "upcoming";
    return "active";
  }

  const upcoming = [
    "upcoming",
    "scheduled",
    "pending",
    "not_started",
    "notstarted",
    "soon",
    "waiting",
  ];
  if (upcoming.includes(s)) return "upcoming";

  const locked = [
    "locked",
    "lock",
    "unavailable",
    "disabled",
    "closed",
    "inactive",
  ];
  if (locked.includes(s)) return "locked";

  if (s.includes("upcome") || s.includes("schedule") || s.includes("pend"))
    return "upcoming";
  if (s.includes("lock") || s.includes("close")) return "locked";

  if (!s) {
    if (!Number.isNaN(startTs) && startTs > now) return "upcoming";
    return "locked";
  }

  return "locked";
}

type LooseExamAttrs = {
  status?: unknown;
  type?: string;
  title?: string;
  description?: string;
  chapter_id?: number | null;
  duration?: number;
  start_time?: string | null;
  end_time?: string | null;
  questions?: unknown[];
  total_marks?: number;
  passing_marks?: number;
  max_attempts?: number | string;
  maxAttempts?: number | string;
  current_attempts?: number | string;
  remaining_attempts?: number | string;
  percentage?: number;
  score?: number;
  result_percentage?: number;
  obtained_marks?: number;
  has_activation?: unknown;
  is_public?: unknown;
  courses?: {
    data: Array<{
      id: string | number;
      attributes?: {
        title?: string;
      };
    }>;
  };
};

function looseExamAttrs(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
): LooseExamAttrs {
  return (exam?.attributes ?? {}) as LooseExamAttrs;
}

function examAttrsForQuizPolicy(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
): Record<string, unknown> {
  const a = looseExamAttrs(exam) as Record<string, unknown>;
  const e = exam as Record<string, unknown>;
  return {
    ...a,
    remaining_attempts: a.remaining_attempts ?? e.remaining_attempts,
    current_attempts: a.current_attempts ?? e.current_attempts,
    max_attempts: a.max_attempts ?? e.max_attempts,
    maxAttempts: a.maxAttempts ?? e.maxAttempts,
    has_activation: a.has_activation ?? e.has_activation,
    is_public: a.is_public ?? e.is_public,
  };
}

/** Parse a positive integer from API (number, or numeric string like `"3"`). */
function coercePositiveInt(value: unknown): number | null {
  if (value == null) return null;
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value > 0
  ) {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number.parseInt(trimmed, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

/**
 * Max attempts from course exam / quiz payload only (no static fallback).
 * Handles Json:API `attributes`, camelCase, string numbers, and occasional top-level fields.
 */
function readMaxAttemptsFromExam(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
): number | null {
  const attrs = looseExamAttrs(exam);
  const fromAttrs =
    coercePositiveInt(attrs.max_attempts) ??
    coercePositiveInt(attrs.maxAttempts);
  if (fromAttrs != null) return fromAttrs;

  const top = exam as Record<string, unknown>;
  return (
    coercePositiveInt(top.max_attempts) ?? coercePositiveInt(top.maxAttempts)
  );
}

/** Non-negative integer (includes 0) from API fields. */
function coerceNonNegativeInt(value: unknown): number | null {
  if (value == null) return null;
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  ) {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number.parseInt(trimmed, 10);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

function readCurrentAttemptsFromExam(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
): number | null {
  const attrs = looseExamAttrs(exam);
  const fromAttrs =
    coerceNonNegativeInt(attrs.current_attempts) ??
    coerceNonNegativeInt((exam as Record<string, unknown>).current_attempts);
  return fromAttrs;
}

function readRemainingAttemptsFromExam(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
): number | null {
  const attrs = looseExamAttrs(exam);
  const direct =
    coerceNonNegativeInt(attrs.remaining_attempts) ??
    coerceNonNegativeInt((exam as Record<string, unknown>).remaining_attempts);
  if (direct != null) return direct;
  const max = readMaxAttemptsFromExam(exam);
  const cur = readCurrentAttemptsFromExam(exam);
  if (max != null && cur != null) return Math.max(0, max - cur);
  return null;
}

function examTypeDisplayLabel(
  attrs: LooseExamAttrs,
  t: StudentDetailsT,
): string | null {
  const raw = attrs.type;
  if (raw == null || String(raw).trim() === "") return null;
  const s = String(raw).trim().toLowerCase();
  if (s === "exam") return t("examsTypeExam");
  if (s === "homework") return t("examsTypeHomework");
  return t("examsTypeRaw", { type: String(raw).trim() });
}

function attemptsSummaryLinesForCourseExam(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
  t: StudentDetailsT,
): string[] {
  const max = readMaxAttemptsFromExam(exam);
  const rem = readRemainingAttemptsFromExam(exam);
  const cur = readCurrentAttemptsFromExam(exam);
  if (rem != null && max != null && cur != null) {
    return [t("examsAttemptsOverview", { remaining: rem, max, current: cur })];
  }
  if (rem != null && max != null) {
    return [t("examsAttemptsRemainingOfMax", { remaining: rem, max })];
  }
  if (cur != null && max != null) {
    return [t("examsAttemptsUsedOfMax", { current: cur, max })];
  }
  if (max != null) {
    return [t("examsAttemptsAllowed", { count: max })];
  }
  return [];
}

/** Chapter ids that have at least one exam with `attributes.chapter_id` set; ignores null/undefined. */
function chapterIdsLinkedToExams(
  exams: Course["attributes"]["exams"] | undefined,
): Set<string> {
  const ids = new Set<string>();
  if (!exams?.length) return ids;
  for (const exam of exams) {
    const chapterId = looseExamAttrs(exam).chapter_id;
    if (chapterId == null) continue;
    ids.add(String(chapterId));
  }
  return ids;
}

function getExamScorePercent(attrs: LooseExamAttrs): number | null {
  for (const value of [attrs.result_percentage, attrs.percentage]) {
    const percentage = clampPercentage(value);
    if (percentage != null) return Math.round(percentage);
  }

  const fromMarks = percentageFromScore(attrs.obtained_marks, attrs.total_marks);
  if (fromMarks != null) return Math.round(fromMarks);

  return null;
}

function chapterLineForExam(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
  lectures: Lecture[],
  t: StudentDetailsT,
): string {
  const attrs = looseExamAttrs(exam);
  const chapterId = attrs.chapter_id;
  const chapterName = chapterTitleForExam(lectures, chapterId);
  return (
    chapterName ??
    (chapterId != null
      ? t("examsChapterFallback", { id: String(chapterId) })
      : t("examsChapterCourse"))
  );
}

/** Resolve chapter title for an exam from nested lectures → chapters (API `chapter_id`). */
function chapterTitleForExam(
  lectures: Lecture[],
  chapterId: number | string | null | undefined,
): string | null {
  if (chapterId == null || chapterId === "") return null;
  const target = String(chapterId);
  for (const lec of lectures) {
    for (const ch of lec.attributes.chapters ?? []) {
      if (String(ch.id) === target) {
        return ch.attributes.title?.trim() || null;
      }
    }
  }
  return null;
}

function examQuestionsReturned(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
): boolean {
  const qs = exam?.attributes?.questions;
  return Array.isArray(qs) && qs.length > 0;
}

function examQuestionCount(
  exam: NonNullable<Course["attributes"]["exams"]>[number],
): number {
  const qs = exam?.attributes?.questions;
  return Array.isArray(qs) ? qs.length : 0;
}

function formatExamDate(
  iso: string | null | undefined,
  locale: string,
): string | null {
  if (!iso?.trim()) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export default function CourseDetailsView({ courseId }: { courseId: string }) {
  const locale = useLocale();
  const dir = locale === "ar" ? "rtl" : "ltr";
  const t = useTranslations("courses.studentDetails");
  const tCard = useTranslations("courses.studentCourseCard");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [activationTarget, setActivationTarget] =
    useState<ActivationModalTarget | null>(null);

  const numericId = Number.parseInt(courseId, 10);
  const idValid = Number.isFinite(numericId) && numericId > 0;

  const {
    data: course,
    isLoading,
    error,
    refetch,
  } = useCourse(numericId, {
    enabled: idValid,
  });

  const lockedCourse = !isLoading && course != null && courseIsLocked(course);

  const tab = detailTabFromSearchParams(searchParams);

  const selectTab = (key: DetailTab) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", key);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const lectures = useMemo(
    () => sortedLectures(course?.attributes?.lectures),
    [course?.attributes?.lectures],
  );

  const courseSocialLinks = useMemo(
    () => normalizeCourseSocialLinks(course),
    [course],
  );
  const coursePosts = useMemo(() => normalizeCoursePosts(course), [course]);

  const heroThumb = course?.attributes?.thumbnail?.trim() || "/Logo.jpeg";
  const instructorName =
    course?.attributes?.instructor?.data?.attributes?.full_name?.trim() ?? "";
  const centerName =
    course?.attributes?.center?.data?.attributes?.name?.trim() ?? "";
  const lectureStatCount = course?.attributes?.stats?.lectures ?? 0;
  const subTitle = course?.attributes?.sub_title?.trim() ?? "";

  /** Hero subtitle: instructor • center • sub_title • N Lectures (reference layout). */
  const heroBannerSubtitleParts = useMemo(() => {
    const parts: string[] = [];
    if (instructorName) parts.push(instructorName);
    if (centerName) parts.push(centerName);
    if (subTitle) parts.push(subTitle);
    parts.push(t("heroLectureCount", { count: lectureStatCount }));
    return parts;
  }, [instructorName, centerName, subTitle, lectureStatCount, t]);

  const tabs: { key: DetailTab; label: string }[] = [
    // Order: lectures & files, exams, community, live, notes, library.
    { key: "lectures", label: t("tabs.lectures") },
    { key: "exams", label: t("tabs.exams") },
    { key: "community", label: t("tabs.community") },
    { key: "liveSession", label: t("tabs.liveSession") },
    { key: "notes", label: t("tabs.notes") },
    { key: "library", label: t("tabs.library") },
  ];

  if (!idValid) {
    return (
      <div
        className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8"
        dir={dir}
      >
        <p className="text-sm text-red-600">{t("invalidId")}</p>
        <Link
          href={`/${locale}/student/courses`}
          className="mt-4 inline-flex text-sm font-medium text-[#2563EB] hover:underline"
        >
          {t("back")}
        </Link>
      </div>
    );
  }

  return (
    <div
      className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8"
      dir={dir}
    >
      <Link
        href={`/${locale}/student/courses`}
        className="mb-6 inline-flex text-sm font-medium text-[#64748B] transition hover:text-[#0F172A] sm:mb-8"
      >
        {t("back")}
      </Link>

      {isLoading && (
        <div className="flex flex-col gap-8 sm:gap-10">
          <div className="mx-auto h-[200px] max-w-[1264px] animate-pulse rounded-[20px] bg-slate-900 shadow-lg sm:h-[228px] md:h-[256px]" />
          <div className="h-12 max-w-xl rounded-lg bg-slate-200" />
          <div className="h-40 rounded-2xl bg-slate-100" />
        </div>
      )}

      {!isLoading && error && (
        // The server's own text ("No query results for model ...") means nothing to a student:
        // a subject they cannot open is hidden (a draft, or not published yet) or gone.
        <div className="rounded-2xl border border-amber-100 bg-amber-50 px-6 py-8 text-center text-sm text-amber-800">
          <p className="font-semibold">
            {/no query results|not found|404/i.test(String(error)) ? t("unavailable") : t("loadFailed")}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-4 rounded-xl bg-white px-4 py-2 text-xs font-bold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
          >
            {t("retry")}
          </button>
        </div>
      )}

      {!isLoading && !error && !course && (
        <div className="rounded-2xl border border-slate-200 bg-white px-8 py-10 text-center text-sm text-slate-600">
          {t("notFound")}
        </div>
      )}

      {!isLoading && !error && course && (
        <div className="flex flex-col gap-8 sm:gap-10 lg:gap-12">
          <section className="relative isolate mx-auto h-[200px] w-full max-w-[1264px] overflow-hidden rounded-[20px] bg-slate-900 shadow-[0_10px_40px_-12px_rgba(15,23,42,0.35)] sm:h-[228px] md:h-[256px]">
            <Image
              src={heroThumb}
              alt=""
              fill
              priority
              className="object-cover object-center"
              sizes="(max-width: 768px) 100vw, 1264px"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent"
              aria-hidden
            />
            <div className="absolute inset-x-0 bottom-0 flex max-h-full flex-col items-start justify-end px-4 pb-4 pt-8 text-start sm:px-6 sm:pb-5 sm:pt-10 md:px-8 md:pb-5 md:pt-12">
              <h1 className="max-w-4xl text-xl font-bold leading-tight tracking-tight text-white sm:text-2xl md:text-[1.75rem] lg:text-[2rem]">
                {course.attributes.title}
              </h1>
              <div className="mt-2 flex max-w-4xl flex-wrap items-center text-xs font-normal leading-snug text-white/95 sm:mt-2.5 sm:text-sm md:text-base">
                {heroBannerSubtitleParts.map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 ? (
                      <span
                        className="mx-2 shrink-0 select-none text-sm text-white/45 sm:mx-3 sm:text-base"
                        aria-hidden
                      >
                        •
                      </span>
                    ) : null}
                    <span className="break-words">{part}</span>
                  </Fragment>
                ))}
              </div>
            </div>
          </section>

          {lockedCourse && (
            <section className="rounded-2xl border border-[#F1F5F9] bg-white p-6 shadow-sm sm:p-8">
              <div className="mx-auto flex max-w-md flex-col items-center text-center">
                <p className="text-sm font-medium text-[#475569]">
                  {tCard("activateToAccess")}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setActivationTarget({
                      mode: "course",
                      itemId: courseId,
                      title: course.attributes.title ?? "",
                    })
                  }
                  className="mt-6 inline-flex w-full max-w-xs items-center justify-center rounded-xl bg-[#2137D6] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#1a2bb3] active:bg-[#162699]"
                >
                  {tCard("activateCourse")}
                </button>
              </div>
            </section>
          )}

          {/* Lectures / files / exams tabs stay pinned under the header while scrolling */}
          <div className="sticky top-14 z-40 -mx-1 overflow-x-auto rounded-2xl bg-white/90 px-1 pb-1 shadow-[0_10px_24px_-22px_rgba(10,16,51,0.45)] backdrop-blur-xl sm:top-16 md:[scrollbar-width:thin] md:[scrollbar-color:rgb(148_163_184)_rgb(241_245_249)] md:[&::-webkit-scrollbar]:h-2 md:[&::-webkit-scrollbar-track]:rounded-full md:[&::-webkit-scrollbar-track]:bg-slate-100 md:[&::-webkit-scrollbar-thumb]:rounded-full md:[&::-webkit-scrollbar-thumb]:bg-slate-300 md:hover:[&::-webkit-scrollbar-thumb]:bg-slate-400">
            <div className="flex min-w-max flex-nowrap items-center gap-1 border-b border-[#E5E7EB] sm:gap-2">
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => selectTab(item.key)}
                  className={`whitespace-nowrap border-b-[3px] py-3.5 px-4 text-sm font-medium transition sm:px-8 sm:py-4 sm:text-[15px] ${tab === item.key
                    ? "border-[var(--primary)] font-bold text-[var(--primary)]"
                    : "border-transparent text-[#64748B] hover:text-[var(--primary)]"
                    }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-[120px]">
            {tab === "lectures" && (
              <LecturesTab
                locale={locale}
                lectures={lectures}
                exams={course.attributes.exams}
                lockedCourse={lockedCourse}
                t={t}
                onRequestChapterActivation={(chapterId, chapterTitle) =>
                  setActivationTarget({
                    mode: "chapter",
                    itemId: chapterId,
                    title: chapterTitle,
                  })
                }
              />
            )}
            {tab === "liveSession" && (() => {
              const liveRooms = (course.attributes as any).live_rooms ?? [];
              if (liveRooms.length === 0) {
                return (
                  <div
                    className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-[#E5E7EB] bg-white px-6 py-14 text-center sm:py-16"
                  >
                    <div
                      className="flex size-14 items-center justify-center rounded-full bg-[#EEF2FF] text-[#2D43D1]"
                      aria-hidden
                    >
                      <Radio className="size-7" strokeWidth={1.75} />
                    </div>
                    <p className="max-w-md text-sm font-medium text-[#64748B] sm:text-base">
                      {locale === "ar" ? "لا توجد جلسات مباشرة لهذه المادة" : "No live sessions for this course"}
                    </p>
                  </div>
                );
              }
              return (
                <div className="flex flex-col gap-4">
                  {liveRooms.map((room: any) => {
                    const attrs = room.attributes ?? {};
                    const status = attrs.status;
                    const isLive = status === "live" || status === "started";
                    const ended = status === "ended";
                    const upcoming = status === "pending" || status === "upcoming";
                    const startedAt = attrs.started_at;
                    const title = attrs.title?.trim() || "—";
                    const instructorFullName = attrs.user?.data?.attributes?.full_name?.trim() || "";

                    const whenLabel = startedAt ? new Date(startedAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : "";

                    return (
                      <div
                        key={room.id}
                        className={`flex flex-col gap-4 rounded-2xl border bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:flex-row sm:items-center sm:justify-between sm:gap-6 ${isLive ? "border-red-200 ring-1 ring-red-200" : "border-[#E5E7EB]"}`}
                      >
                        <div className="flex min-w-0 items-start gap-4">
                          <div className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${isLive ? "bg-red-600" : ended ? "bg-[#F1F5F9]" : "bg-[#EEF2FF]"}`}>
                            {isLive ? (
                              <Radio size={22} className="text-white" />
                            ) : ended ? (
                              <CheckCircle size={22} className="text-[#94A3B8]" />
                            ) : (
                              <Calendar size={22} className="text-[#2D43D1]" />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {isLive && (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
                                  <span className="size-1.5 animate-pulse rounded-full bg-white" />
                                  {locale === "ar" ? "مباشر الآن" : "Live Now"}
                                </span>
                              )}
                              {upcoming && (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-bold text-blue-700">
                                  <Clock size={11} />
                                  {locale === "ar" ? "قادم" : "Upcoming"}
                                </span>
                              )}
                              {ended && (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F1F5F9] px-2.5 py-1 text-[11px] font-semibold text-[#64748B]">
                                  <CheckCircle size={11} />
                                  {locale === "ar" ? "انتهى" : "Ended"}
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1.5 truncate text-[15px] font-bold text-[#0F172A]">{title}</h3>
                            {instructorFullName && (
                              <p className="mt-0.5 truncate text-sm text-[#64748B]">{instructorFullName}</p>
                            )}
                            {upcoming && <ScheduledCountdown date={startedAt} />}
                            {whenLabel && (
                              <p className="mt-1 text-xs text-[#94A3B8]">{whenLabel}</p>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0">
                          {isLive ? (
                            <Link href={`/${locale}/student/live-sessions/${room.id}`}>
                              <button className="flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all hover:bg-red-700 active:scale-95">
                                <Radio size={16} />
                                {locale === "ar" ? "انضم الآن" : "Join Now"}
                              </button>
                            </Link>
                          ) : (
                            <Link href={`/${locale}/student/live-sessions/${room.id}`}>
                              <button className="flex items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-5 py-2.5 text-sm font-semibold text-[#64748B] transition-all hover:bg-[#F8FAFC]">
                                {locale === "ar" ? "عرض" : "View"}
                              </button>
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
            {tab === "exams" && (
              <ExamsTab
                exams={course.attributes.exams}
                courseTitle={course.attributes.title}
                courseId={courseId}
                lockedCourse={lockedCourse}
                locale={locale}
                lectures={lectures}
                t={t}
                onRequestQuizActivation={(quizId, title) =>
                  setActivationTarget({
                    mode: "quiz",
                    itemId: quizId,
                    title,
                  })
                }
              />
            )}
            {tab === "notes" && (
              <StudentCourseNotesTab
                notes={course.attributes.notes as Note[] | undefined}
                courseId={numericId}
                courseTitle={course.attributes.title}
                onNotesUpdated={() => {
                  void refetch();
                }}
              />
            )}
            {tab === "community" && (
              <StudentCommunityFeed
                courseId={numericId}
                embedded
                socialLinksFromCourse={courseSocialLinks}
                postsFromCourse={coursePosts}
                onPostsRefresh={() => {
                  void refetch();
                }}
              />
            )}
            {tab === "library" && (
              <StudentCourseLibraryTab
                courseId={numericId}
                courseTitle={course.attributes.title ?? ""}
                locale={locale}
              />
            )}
          </div>
        </div>
      )}

      {!isLoading && !error && course && (
        <StudentCourseActivationModal
          open={activationTarget !== null}
          onClose={() => setActivationTarget(null)}
          courseId={activationTarget?.itemId ?? courseId}
          courseTitle={activationTarget?.title ?? course.attributes.title ?? ""}
          activationItemType={
            activationTarget?.mode === "chapter"
              ? "chapter"
              : activationTarget?.mode === "quiz"
                ? "quiz"
                : "course"
          }
          onActivated={async () => {
            await refetch();
          }}
        />
      )}
    </div>
  );
}

function LecturesTab({
  locale,
  lectures,
  exams,
  lockedCourse,
  t,
  onRequestChapterActivation,
}: {
  locale: string;
  lectures: Lecture[];
  exams: Course["attributes"]["exams"] | undefined;
  lockedCourse: boolean;
  t: StudentDetailsT;
  onRequestChapterActivation: (chapterId: string, chapterTitle: string) => void;
}) {
  const chapterIdsWithExams = useMemo(
    () => chapterIdsLinkedToExams(exams),
    [exams],
  );
  // Lectures start open; "close all" leaves just their headers, one under the other.
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const ar = locale === "ar";
  const toggleLecture = (id: string) => setClosed((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  if (!lectures.length) {
    return (
      <p className="rounded-2xl border border-[#E5E7EB] bg-white px-6 py-10 text-center text-sm text-[#64748B]">
        {t("lecturesEmpty")}
      </p>
    );
  }

  const allClosed = lectures.every((lecture) => closed.has(String(lecture.id)));
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {lectures.length > 1 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setClosed(allClosed ? new Set() : new Set(lectures.map((lecture) => String(lecture.id))))}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm font-semibold text-[#334155] shadow-sm transition hover:border-[#2D46E8]/40 hover:text-[#2D46E8]"
          >
            {allClosed ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
            {allClosed ? (ar ? "فتح كل المحاضرات" : "Open all lectures") : (ar ? "قفل كل المحاضرات" : "Close all lectures")}
          </button>
        </div>
      )}
      {lectures.map((lecture) => {
        // A lesson scheduled for later must not appear at all — not even greyed
        // out — so it is dropped before the rows and the part counter are built.
        const chapters = (lecture.attributes.chapters ?? []).filter(
          // `isChapterHiddenFromStudent` covers both `not_published` and
          // `outside_schedule`, plus the legacy schedule start/end timestamps.
          (ch) => !isChapterHiddenFromStudent(ch),
        );
        const partCount = chapters.length;
        const isOpen = !closed.has(String(lecture.id));
        const thumbnail = (lecture.attributes as { thumbnail?: string | null }).thumbnail || null;

        return (
          <div
            key={lecture.id}
            className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-sm sm:rounded-2xl"
          >
            <button
              type="button"
              onClick={() => toggleLecture(String(lecture.id))}
              aria-expanded={isOpen}
              className={`flex w-full items-center gap-3 px-4 py-3 text-start sm:gap-4 sm:px-6 sm:py-4 ${isOpen ? "border-b border-[#E5E7EB]" : ""}`}
              style={{ backgroundColor: C_SECTION_BG }}
            >
              {thumbnail && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbnail} alt="" loading="lazy" className="h-14 w-24 shrink-0 rounded-lg object-cover shadow-sm sm:h-16 sm:w-28" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold leading-snug text-[#0F172A] sm:text-lg md:text-xl">{lecture.attributes.title}</span>
                <span className="mt-0.5 block text-xs font-medium text-[#64748B] sm:text-sm">{ar ? `${partCount} درس` : `${partCount} lessons`}</span>
              </span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-[#64748B] transition-transform ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && <div className="divide-y divide-[#E5E7EB] px-3 sm:px-6">
              {chapters.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#64748B] sm:py-12">
                  {t("lectureNoParts")}
                </p>
              ) : (
                chapters.map((chapter, chIdx) => (
                  <ChapterRow
                    key={chapter.id}
                    locale={locale}
                    chapter={chapter}
                    itemIndexWithinLecture={chIdx + 1}
                    partCount={partCount}
                    chapterHasExam={chapterIdsWithExams.has(String(chapter.id))}
                    lockedCourse={lockedCourse}
                    t={t}
                    onRequestChapterActivation={onRequestChapterActivation}
                  />
                ))
              )}
            </div>}
          </div>
        );
      })}
    </div>
  );
}

function ChapterRow({
  locale,
  chapter,
  itemIndexWithinLecture,
  partCount,
  chapterHasExam,
  lockedCourse,
  t,
  onRequestChapterActivation,
}: {
  locale: string;
  chapter: Chapter;
  itemIndexWithinLecture: number;
  partCount: number;
  chapterHasExam: boolean;
  lockedCourse: boolean;
  t: StudentDetailsT;
  onRequestChapterActivation: (chapterId: string, chapterTitle: string) => void;
}) {
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const attrs = chapter.attributes;
  const hasPdf = hasPdfAttachment(chapter);
  const pdfUrl = getFirstPdfUrl(chapter);
  const watchAccessState = attrs.watch_access_state;
  const videoPlayable = watchAccessState === "available";
  const pdfVisible = isStudentChapterPdfVisible(chapter, lockedCourse);
  const videoRequiresActivation = watchAccessState === "activation_required";
  const pdfRequiresActivation = isStudentChapterPdfRequiresActivation(chapter, lockedCourse);

  const chapterTitleForModal = attrs.title?.trim() ?? "";
  const openChapterActivation = () =>
    onRequestChapterActivation(String(chapter.id), chapterTitleForModal);
  const duration = attrs.duration ?? "—";
  const maxViews = attrs.max_views;
  const currentViews = attrs.current_user_views ?? 0;
  const viewsLabel =
    maxViews != null && maxViews > 0
      ? t("viewsUsageBadge", {
        current: currentViews,
        max: maxViews,
      })
      : t("viewsUnlimited");
  // Also when the count says so: the server keeps the lesson open for the opening that used the
  // last view, but from this list any opening is a new one.
  const viewsExhausted =
    watchAccessState === "view_limit_reached" ||
    (watchAccessState === "available" && maxViews != null && maxViews > 0 && currentViews >= maxViews);
  // A video still being converted is worth telling the student about.
  // `not_published` is NOT handled here: a lesson scheduled for later is
  // filtered out of the list altogether rather than shown greyed out.
  const chapterNotYetAvailable = watchAccessState === "video_not_ready";

  // Some chapters are PDF-only — they must never show a video control, not even
  // an "activate" one. The backend withholds the video URLs while a lesson is
  // locked, so the URL probe alone cannot tell "PDF-only" from "locked video";
  // `video_status: "none"` is the backend's explicit "this lesson has no video"
  // marker, and a non-empty duration is the fallback signal for payloads that
  // predate it (a real video always reports a duration, a PDF-only part never
  // does).
  const hasVideoContent = chapterHasVideo(attrs);
  // A live session's lesson: the session itself until its recording is the lesson video.
  const live = attrs.type === "live" ? attrs.live ?? null : null;

  const videoButton: "watch" | "activate" | "hidden" = (() => {
    if (!hasVideoContent) return "hidden";
    if (!videoPlayable) return videoRequiresActivation ? "activate" : "hidden";
    return "watch";
  })();

  /**
   * Independent PDF button state.
   * CASE 2: is_locked===false → pdfVisible is true → "open".
   * CASE 1: locked, is_free_preview_attachment → "open"; no flag → "hidden" (Activate button shown separately).
   */
  const pdfButton: "open" | "activate" | "hidden" = (() => {
    if (!hasPdf) return "hidden";
    if (!pdfUrl) return "hidden";
    if (pdfVisible && !pdfRequiresActivation) return "open";
    if (pdfRequiresActivation) return "activate";
    return "hidden";
  })();

  const watchHref = `/${locale}/student/courses/watch/${chapter.id}`;

  let iconWrap =
    "flex size-[52px] shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] sm:size-12";
  let iconColor = C_PRIMARY;
  let IconEl: typeof Play | typeof Lock | typeof FileText = Play;

  // Locked means "nothing on this row can be opened" — a PDF-only part whose
  // file is free stays unlocked even though its (non-existent) video is not.
  const isEffectivelyLocked = videoButton !== "watch" && pdfButton !== "open";
  const needsAnyActivation = videoButton === "activate" || pdfButton === "activate";

  if (!hasVideoContent && pdfButton === "open") IconEl = FileText;

  if (viewsExhausted) {
    iconWrap =
      "flex size-[52px] shrink-0 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#DC2626] sm:size-12";
    iconColor = "#DC2626";
    IconEl = Lock;
  } else if (isEffectivelyLocked) {
    iconWrap =
      "flex size-[52px] shrink-0 items-center justify-center rounded-xl bg-[#F1F5F9] text-[#94A3B8] sm:size-12";
    iconColor = "#94A3B8";
    IconEl = Lock;
  }

  const heading = t("chapterItemHeading", {
    number: itemIndexWithinLecture,
    title: attrs.title,
  });

  if (live && !hasVideoContent) return <LiveChapterRow heading={heading} live={live} />;

  return (
    <div className="flex flex-col gap-5 py-6 sm:flex-row sm:items-stretch sm:gap-8 sm:py-6 md:gap-10">
      <div className="flex min-w-0 flex-1 flex-row items-start gap-4 sm:items-center sm:gap-6">
        {videoButton === "watch" ? (
          <Link
            href={watchHref}
            prefetch
            title={t("watch")}
            aria-label={t("watch")}
            className={`${iconWrap} shrink-0 transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D43D1]`}
            style={{ color: iconColor }}
          >
            <IconEl
              className="size-[22px] sm:size-5"
              strokeWidth={2}
              fill="none"
            />
          </Link>
        ) : (
          <div
            className={`${iconWrap} shrink-0`}
            style={{ color: isEffectivelyLocked ? undefined : iconColor }}
            aria-hidden={isEffectivelyLocked}
          >
            <IconEl
              className="size-[22px] sm:size-5"
              strokeWidth={2}
              fill="none"
            />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold leading-snug text-[#0F172A] sm:text-[17px] md:text-lg">
            {heading}
            {attrs.type === "live" ? <LiveRecordingTag /> : null}
          </h3>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs leading-relaxed text-[#64748B] sm:mt-3.5 sm:gap-x-5 sm:text-[13px]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5 shrink-0 opacity-80" strokeWidth={2} />
              {duration}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Eye className="size-3.5 shrink-0 opacity-80" strokeWidth={2} />
              {viewsLabel}
            </span>
            {/* The lecture's lesson count ("4 دروس") repeated on every lesson is removed: it was the
                same number on each row and read as if the lesson itself had parts. */}
          </div>
          <div className="mt-3 flex flex-wrap gap-2 sm:mt-4 sm:gap-2.5">
            {chapterHasExam && (
              <span className="inline-flex items-center justify-center rounded-md px-2.5 py-1 text-[11px] font-semibold leading-tight bg-[#FFF7ED] text-[#C2410C]">
                {t("hasExam")}
              </span>
            )}
            {videoRequiresActivation && hasVideoContent ? (
              <span className="inline-flex items-center justify-center rounded-md px-2.5 py-1 text-[11px] font-semibold leading-tight bg-amber-50 text-amber-900">
                {t("watchAccessPending")}
              </span>
            ) : null}
            {chapterNotYetAvailable && hasVideoContent ? (
              <span className="inline-flex items-center justify-center rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold leading-tight text-slate-700">
                {t("chapterNotAvailable")}
              </span>
            ) : null}
            {viewsExhausted ? (
              <span className="inline-flex items-center justify-center rounded-md px-2.5 py-1 text-[11px] font-semibold leading-tight bg-red-50 text-red-900">
                {t("viewsExhausted")}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex w-full shrink-0 flex-col gap-2.5 sm:min-w-[10.5rem] sm:w-auto sm:justify-center sm:gap-3 md:min-w-[12rem]">
        {/*
          Render exactly what's actionable:
          - Chapter locked  → ONE gray "Activate" button.
          - Views exhausted → ONE red  "Re-activate" button.
          - Otherwise       → video button (if any) + PDF button (if any).
            When only one of the two is available we render a single button;
            when both are available we render up to two stacked buttons.
            Free-preview content opens directly; paid content shows an
            "Activate" button specific to the type (video vs PDF).
        */}
        {viewsExhausted ? (
          <button
            type="button"
            onClick={openChapterActivation}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#DC2626] bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#DC2626] transition hover:bg-[#FEE2E2] sm:min-h-10 sm:py-2.5"
          >
            <Power
              className="size-4 shrink-0 opacity-95"
              strokeWidth={2}
              aria-hidden
            />
            {t("reactivate")}
          </button>
        ) : (
          <>
            {videoButton === "watch" && (
              <Link
                href={watchHref}
                prefetch
                className="inline-flex min-h-11 w-full items-center justify-center gap-0.5 rounded-xl bg-[#2D43D1] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2436b0] sm:min-h-10 sm:py-2.5"
              >
                {t("watch")}
                <ChevronRight
                  className="size-4 shrink-0 rtl:rotate-180"
                  strokeWidth={2.5}
                />
              </Link>
            )}

            {pdfButton === "open" && pdfUrl && (
              <button
                type="button"
                onClick={() => setPdfPreviewOpen(true)}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2D43D1] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2436b0] sm:min-h-10 sm:py-2.5"
              >
                <FileText className="size-4 shrink-0" strokeWidth={2} />
                {t("openPdf")}
              </button>
            )}

            {(videoButton === "activate" || pdfButton === "activate") && (
              <button
                type="button"
                onClick={openChapterActivation}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3 text-sm font-semibold text-[#475569] transition hover:bg-[#EFF6FF] sm:min-h-10 sm:py-2.5"
              >
                <Power
                  className="size-4 shrink-0 opacity-90"
                  strokeWidth={2}
                  aria-hidden
                />
                {t("activateChapter")}
              </button>
            )}

            {videoButton === "hidden" && pdfButton === "hidden" && !needsAnyActivation && videoPlayable && (
              <span className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-600 sm:min-h-10 sm:py-2.5">
                {t("watchNoVideo")}
              </span>
            )}
          </>
        )}
      </div>

      <PdfPreviewModal
        open={pdfPreviewOpen}
        onClose={() => setPdfPreviewOpen(false)}
        pdfUrl={pdfUrl}
        title={attrs.title}
        contentType="chapters"
        chapterId={Number(chapter.id)}
        viewByMinute={attrs.view_by_minute || 30}
      />
    </div>
  );
}

type CourseExamItem = NonNullable<Course["attributes"]["exams"]>[number];

function examSubtitle(attrs: LooseExamAttrs, courseTitle: string): string {
  const d = attrs.description?.trim();
  return d || courseTitle;
}

function ExamsTab({
  exams,
  courseTitle,
  courseId,
  lockedCourse,
  locale,
  lectures,
  t,
  onRequestQuizActivation,
}: {
  exams: Course["attributes"]["exams"] | undefined;
  courseTitle: string;
  courseId: string;
  lockedCourse: boolean;
  locale: string;
  lectures: Lecture[];
  t: StudentDetailsT;
  onRequestQuizActivation: (quizId: string, title: string) => void;
}) {
  const { active, upcoming, completed, locked, expired } = useMemo(() => {
    const buckets: Record<StudentExamBucket, CourseExamItem[]> = {
      active: [],
      upcoming: [],
      completed: [],
      locked: [],
      expired: [],
    };
    if (!exams?.length) return buckets;
    for (const exam of exams) {
      const b = classifyExamBucket(exam, lockedCourse);
      if (b) buckets[b].push(exam);
    }
    return buckets;
  }, [exams]);

  if (!exams?.length) {
    return (
      <p className="rounded-2xl border border-[#E5E7EB] bg-white px-6 py-10 text-center text-sm text-[#64748B]">
        {t("examsEmpty")}
      </p>
    );
  }

  const gridCls = STUDENT_EXAM_GRID;
  const cardBase = STUDENT_EXAM_CARD_BASE;

  const renderActiveExamCard = (exam: CourseExamItem) => {
    const examId = String(exam?.attributes?.id ?? exam?.id ?? "");
    const attrs = looseExamAttrs(exam);
    const title = attrs.title?.trim() || "—";
    const chapterLine = chapterLineForExam(exam, lectures, t);
    const durationMin =
      typeof attrs.duration === "number" && Number.isFinite(attrs.duration)
        ? attrs.duration
        : 0;
    const showQuestions = examQuestionsReturned(exam);
    const qCount = showQuestions ? examQuestionCount(exam) : 0;
    const totalMarks =
      typeof attrs.total_marks === "number" &&
        Number.isFinite(attrs.total_marks)
        ? attrs.total_marks
        : null;
    const passingMarks =
      typeof attrs.passing_marks === "number" &&
        Number.isFinite(attrs.passing_marks)
        ? attrs.passing_marks
        : null;
    const deadlineStr = formatExamDate(attrs.end_time ?? null, locale);
    const showMarks = totalMarks != null && passingMarks != null;
    const attemptsLines = attemptsSummaryLinesForCourseExam(exam, t);
    const typeLabel = examTypeDisplayLabel(attrs, t);
    const showTotalMarksOnly =
      typeof attrs.total_marks === "number" &&
      Number.isFinite(attrs.total_marks);
    const startHref = buildStudentStartExamHref(locale, examId, courseId);
    const policyAttrs = examAttrsForQuizPolicy(exam);
    const needsReactivateAttempts =
      quizNeedsReactivationAfterExhaustedAttempts(policyAttrs);

    return (
      <li key={examId || title} className={`${cardBase} border-emerald-200`}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 flex-1 text-base font-bold leading-snug text-[#0F172A] sm:text-lg">
            {title}
          </h3>
          <span
            className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-wide sm:text-xs"
            style={{ backgroundColor: "#DCFCE7", color: "#008236" }}
          >
            {t("examsAvailableBadge")}
          </span>
        </div>
        <p className="mt-2 text-sm text-[#64748B]">
          {examSubtitle(attrs, courseTitle)}
        </p>
        <div className="mt-4 space-y-2.5 text-sm text-[#64748B]">
          <div className="flex items-center gap-2.5">
            <BookOpen
              className="size-4 shrink-0 text-[#94A3B8]"
              strokeWidth={2}
              aria-hidden
            />
            <span>{chapterLine}</span>
          </div>
          {typeLabel ? (
            <div className="flex items-center gap-2.5">
              <Tag
                className="size-4 shrink-0 text-[#94A3B8]"
                strokeWidth={2}
                aria-hidden
              />
              <span>{t("examsTypeLabel", { type: typeLabel })}</span>
            </div>
          ) : null}
          {durationMin > 0 ? (
            <div className="flex items-center gap-2.5">
              <Clock
                className="size-4 shrink-0 text-[#94A3B8]"
                strokeWidth={2}
                aria-hidden
              />
              <span>{t("examsDurationMinutes", { count: durationMin })}</span>
            </div>
          ) : null}
          {showMarks ? (
            <div className="flex items-center gap-2.5">
              <Target
                className="size-4 shrink-0 text-[#94A3B8]"
                strokeWidth={2}
                aria-hidden
              />
              <span>
                {t("examsPassMarks", {
                  passing: passingMarks ?? 0,
                  total: totalMarks ?? 0,
                })}
              </span>
            </div>
          ) : null}
          {showTotalMarksOnly && !showMarks ? (
            <div className="flex items-center gap-2.5">
              <FileText
                className="size-4 shrink-0 text-[#94A3B8]"
                strokeWidth={2}
                aria-hidden
              />
              <span>
                {t("examsTotalMarks", { count: attrs.total_marks ?? 0 })}
              </span>
            </div>
          ) : null}
          {attemptsLines.map((line, li) => (
            <div key={`a-${li}-${line}`} className="flex items-center gap-2.5">
              <ListOrdered
                className="size-4 shrink-0 text-[#94A3B8]"
                strokeWidth={2}
                aria-hidden
              />
              <span>{line}</span>
            </div>
          ))}
          {deadlineStr ? (
            <div className="flex items-center gap-2.5">
              <Calendar
                className="size-4 shrink-0 text-[#94A3B8]"
                strokeWidth={2}
                aria-hidden
              />
              <span>{t("examsDeadline", { date: deadlineStr })}</span>
            </div>
          ) : null}
          {showQuestions ? (
            <div className="flex items-center gap-2.5">
              <FileText
                className="size-4 shrink-0 text-[#94A3B8]"
                strokeWidth={2}
                aria-hidden
              />
              <span>{t("examsQuestionCount", { count: qCount })}</span>
            </div>
          ) : null}
        </div>
        {needsReactivateAttempts ? (
          <>
            <div className="mt-3 rounded-lg border border-amber-200/80 bg-amber-50/90 px-3 py-2.5">
              <p className="text-sm font-semibold text-amber-950">
                {t("examsReactivateAttemptsTitle")}
              </p>
              <p className="mt-1 text-xs font-medium text-amber-900/85">
                {t("examsReactivateAttemptsBody")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRequestQuizActivation(examId, title)}
              className="mt-5 w-full rounded-xl bg-[#2137D6] px-4 py-3 text-center text-sm font-bold text-white shadow-sm transition hover:bg-[#1a2bb3] sm:mt-6"
            >
              {t("examsActivateQuizForAccess")}
            </button>
          </>
        ) : (
          <Link
            href={startHref}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00A63E] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#009035] active:bg-[#007d2f] sm:mt-6 sm:py-3.5"
          >
            <Play
              className="size-[18px] shrink-0 text-white"
              strokeWidth={2.5}
            />
            <span>{t("examsStartExam")}</span>
          </Link>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-10 sm:gap-12">
      <section className="space-y-4 sm:space-y-5">
        <h2 className="text-lg font-bold tracking-tight text-[#0F172A] sm:text-xl">
          {t("examsAvailableNow")}
        </h2>
        {active.length === 0 ? (
          <p className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-5 py-8 text-center text-sm text-[#64748B]">
            {t("examsNoActiveExams")}
          </p>
        ) : (
          <ul className={gridCls}>
            {active.map((exam) => renderActiveExamCard(exam))}
          </ul>
        )}
      </section>

      {upcoming.length > 0 ? (
        <section className="space-y-4 sm:space-y-5">
          <h2 className="text-lg font-bold tracking-tight text-[#0F172A] sm:text-xl">
            {t("examsUpcomingTitle")}
          </h2>
          <ul className={gridCls}>
            {upcoming.map((exam) => {
              const examId = String(exam?.attributes?.id ?? exam?.id ?? "");
              const attrs = looseExamAttrs(exam);
              const title = attrs.title?.trim() || "—";
              const chapterLine = chapterLineForExam(exam, lectures, t);
              const durationMin =
                typeof attrs.duration === "number" &&
                  Number.isFinite(attrs.duration)
                  ? attrs.duration
                  : 0;
              const showQuestions = examQuestionsReturned(exam);
              const qCount = showQuestions ? examQuestionCount(exam) : 0;
              const startStr = formatExamDate(attrs.start_time ?? null, locale);
              const typeLabel = examTypeDisplayLabel(attrs, t);
              const attemptsLines = attemptsSummaryLinesForCourseExam(exam, t);
              const totalMarksNum =
                typeof attrs.total_marks === "number" &&
                  Number.isFinite(attrs.total_marks)
                  ? attrs.total_marks
                  : null;
              const passingMarksNum =
                typeof attrs.passing_marks === "number" &&
                  Number.isFinite(attrs.passing_marks)
                  ? attrs.passing_marks
                  : null;
              const showPassMarks =
                totalMarksNum != null && passingMarksNum != null;

              return (
                <li key={examId || title} className={cardBase}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold leading-snug text-[#0F172A] sm:text-lg">
                        {title}
                      </h3>
                      <p className="mt-1.5 text-sm text-[#64748B]">
                        {examSubtitle(attrs, courseTitle)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 space-y-2.5 text-sm text-[#64748B]">
                    <div className="flex items-center gap-2.5">
                      <BookOpen
                        className="size-4 shrink-0 text-[#94A3B8]"
                        strokeWidth={2}
                        aria-hidden
                      />
                      <span>{chapterLine}</span>
                    </div>
                    {typeLabel ? (
                      <div className="flex items-center gap-2.5">
                        <Tag
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{t("examsTypeLabel", { type: typeLabel })}</span>
                      </div>
                    ) : null}
                    {startStr ? (
                      <div className="flex items-center gap-2.5">
                        <Calendar
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{startStr}</span>
                      </div>
                    ) : null}
                    {durationMin > 0 ? (
                      <div className="flex items-center gap-2.5">
                        <Clock
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsDurationMinutes", { count: durationMin })}
                        </span>
                      </div>
                    ) : null}
                    {showPassMarks ? (
                      <div className="flex items-center gap-2.5">
                        <Target
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsPassMarks", {
                            passing: passingMarksNum ?? 0,
                            total: totalMarksNum ?? 0,
                          })}
                        </span>
                      </div>
                    ) : null}
                    {totalMarksNum != null && !showPassMarks ? (
                      <div className="flex items-center gap-2.5">
                        <FileText
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsTotalMarks", { count: totalMarksNum })}
                        </span>
                      </div>
                    ) : null}
                    {attemptsLines.map((line, li) => (
                      <div
                        key={`u-${li}-${line}`}
                        className="flex items-center gap-2.5"
                      >
                        <ListOrdered
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{line}</span>
                      </div>
                    ))}
                    {showQuestions ? (
                      <div className="flex items-center gap-2.5">
                        <FileText
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsQuestionCount", { count: qCount })}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    disabled
                    className="mt-5 w-full cursor-not-allowed rounded-lg bg-[#F1F5F9] py-3 text-center text-sm font-semibold text-[#64748B] sm:mt-6"
                  >
                    <ScheduledCountdown date={attrs.start_time} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {completed.length > 0 ? (
        <section className="space-y-4 sm:space-y-5">
          <h2 className="text-lg font-bold tracking-tight text-[#0F172A] sm:text-xl">
            {t("examsCompletedTitle")}
          </h2>
          <ul className={gridCls}>
            {completed.map((exam) => {
              const examId = String(exam?.attributes?.id ?? exam?.id ?? "");
              const attrs = looseExamAttrs(exam);
              const title = attrs.title?.trim() || "—";
              const chapterLine = chapterLineForExam(exam, lectures, t);
              const durationMin =
                typeof attrs.duration === "number" &&
                  Number.isFinite(attrs.duration)
                  ? attrs.duration
                  : 0;
              const showQuestions = examQuestionsReturned(exam);
              const qCount = showQuestions ? examQuestionCount(exam) : 0;
              const scorePct = getExamScorePercent(attrs);
              const metaParts: string[] = [];
              if (showQuestions)
                metaParts.push(t("examsQuestionCount", { count: qCount }));
              if (durationMin > 0)
                metaParts.push(
                  t("examsDurationMinutes", { count: durationMin }),
                );
              const metaLine = metaParts.join(" • ");
              const typeLabel = examTypeDisplayLabel(attrs, t);
              const attemptsLines = attemptsSummaryLinesForCourseExam(exam, t);
              const totalMarksNum =
                typeof attrs.total_marks === "number" &&
                  Number.isFinite(attrs.total_marks)
                  ? attrs.total_marks
                  : null;
              const passingMarksNum =
                typeof attrs.passing_marks === "number" &&
                  Number.isFinite(attrs.passing_marks)
                  ? attrs.passing_marks
                  : null;
              const showPassMarks =
                totalMarksNum != null && passingMarksNum != null;
              const resultHref = `/${locale}/student/exams/result/${encodeURIComponent(examId)}`;
              const policyAttrs = examAttrsForQuizPolicy(exam);
              const needsReactivateAttempts =
                quizNeedsReactivationAfterExhaustedAttempts(policyAttrs);

              return (
                <li key={examId || title} className={cardBase}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold leading-snug text-[#0F172A] sm:text-lg">
                        {title}
                      </h3>
                      <p className="mt-1.5 text-sm text-[#64748B]">
                        {examSubtitle(attrs, courseTitle)}
                      </p>
                    </div>
                    {scorePct != null ? (
                      <div className="flex shrink-0 items-center gap-1 text-emerald-600">
                        <CheckCircle
                          className="size-5 shrink-0"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span className="text-base font-bold">{scorePct}%</span>
                      </div>
                    ) : null}
                  </div>
                  <div className="mt-4 space-y-2.5 text-sm text-[#64748B]">
                    <div className="flex items-center gap-2.5">
                      <BookOpen
                        className="size-4 shrink-0 text-[#94A3B8]"
                        strokeWidth={2}
                        aria-hidden
                      />
                      <span>{chapterLine}</span>
                    </div>
                    {typeLabel ? (
                      <div className="flex items-center gap-2.5">
                        <Tag
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{t("examsTypeLabel", { type: typeLabel })}</span>
                      </div>
                    ) : null}
                    {showPassMarks ? (
                      <div className="flex items-center gap-2.5">
                        <Target
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsPassMarks", {
                            passing: passingMarksNum ?? 0,
                            total: totalMarksNum ?? 0,
                          })}
                        </span>
                      </div>
                    ) : null}
                    {totalMarksNum != null && !showPassMarks ? (
                      <div className="flex items-center gap-2.5">
                        <FileText
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsTotalMarks", { count: totalMarksNum })}
                        </span>
                      </div>
                    ) : null}
                    {attemptsLines.map((line, li) => (
                      <div
                        key={`u-${li}-${line}`}
                        className="flex items-center gap-2.5"
                      >
                        <ListOrdered
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{line}</span>
                      </div>
                    ))}
                    {metaLine ? (
                      <div className="flex items-center gap-2.5">
                        <FileText
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{metaLine}</span>
                      </div>
                    ) : null}
                  </div>
                  {needsReactivateAttempts ? (
                    <>
                      <div className="mt-3 rounded-lg border border-amber-200/80 bg-amber-50/90 px-3 py-2.5">
                        <p className="text-sm font-semibold text-amber-950">
                          {t("examsReactivateAttemptsTitle")}
                        </p>
                        <p className="mt-1 text-xs font-medium text-amber-900/85">
                          {t("examsReactivateAttemptsBody")}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRequestQuizActivation(examId, title)}
                        className="mt-3 w-full rounded-xl bg-[#2137D6] px-4 py-3 text-center text-sm font-bold text-white shadow-sm transition hover:bg-[#1a2bb3]"
                      >
                        {t("examsActivateQuizForAccess")}
                      </button>
                    </>
                  ) : null}
                  {examId ? (
                    <Link
                      href={resultHref}
                      className={`inline-flex w-full items-center justify-center rounded-xl bg-[#2D43D1] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2436b0] ${needsReactivateAttempts ? "mt-3" : "mt-5 sm:mt-6"}`}
                    >
                      {t("examsViewResults")}
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {expired.length > 0 ? (
        <section className="space-y-4 sm:space-y-5">
          <h2 className="text-lg font-bold tracking-tight text-[#0F172A] sm:text-xl">
            {t("examsExpiredTitle")}
          </h2>
          <ul className={gridCls}>
            {expired.map((exam) => {
              const examId = String(exam?.attributes?.id ?? exam?.id ?? "");
              const attrs = looseExamAttrs(exam);
              const title = attrs.title?.trim() || "—";
              const chapterLine = chapterLineForExam(exam, lectures, t);
              const endStr = formatExamDate(attrs.end_time ?? null, locale);
              const typeLabel = examTypeDisplayLabel(attrs, t);
              const attemptsLines = attemptsSummaryLinesForCourseExam(exam, t);
              const durationMin =
                typeof attrs.duration === "number" &&
                  Number.isFinite(attrs.duration)
                  ? attrs.duration
                  : 0;
              const totalMarksNum =
                typeof attrs.total_marks === "number" &&
                  Number.isFinite(attrs.total_marks)
                  ? attrs.total_marks
                  : null;
              const passingMarksNum =
                typeof attrs.passing_marks === "number" &&
                  Number.isFinite(attrs.passing_marks)
                  ? attrs.passing_marks
                  : null;
              const showPassMarks =
                totalMarksNum != null && passingMarksNum != null;

              return (
                <li
                  key={examId || title}
                  className={`${cardBase} border-rose-100`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold leading-snug text-[#0F172A] sm:text-lg">
                        {title}
                      </h3>
                      <p className="mt-1.5 text-sm text-[#64748B]">
                        {examSubtitle(attrs, courseTitle)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 sm:text-xs">
                      {t("examsExpiredBadge")}
                    </span>
                  </div>
                  <div className="mt-3 rounded-lg border border-rose-200/90 bg-rose-50/90 px-3 py-2.5">
                    <div className="flex gap-2">
                      <XCircle
                        className="mt-0.5 size-4 shrink-0 text-rose-700"
                        strokeWidth={2}
                        aria-hidden
                      />
                      <p className="text-sm font-medium leading-snug text-rose-950">
                        {t("examsExpiredHint")}
                      </p>
                    </div>
                    {endStr ? (
                      <p className="mt-2 text-xs font-medium text-rose-900/90">
                        {t("examsEndedOn", { date: endStr })}
                      </p>
                    ) : null}
                  </div>
                  <div className="mt-4 space-y-2.5 text-sm text-[#64748B]">
                    <div className="flex items-center gap-2.5">
                      <BookOpen
                        className="size-4 shrink-0 text-[#94A3B8]"
                        strokeWidth={2}
                        aria-hidden
                      />
                      <span>{chapterLine}</span>
                    </div>
                    {typeLabel ? (
                      <div className="flex items-center gap-2.5">
                        <Tag
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{t("examsTypeLabel", { type: typeLabel })}</span>
                      </div>
                    ) : null}
                    {durationMin > 0 ? (
                      <div className="flex items-center gap-2.5">
                        <Clock
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsDurationMinutes", { count: durationMin })}
                        </span>
                      </div>
                    ) : null}
                    {showPassMarks ? (
                      <div className="flex items-center gap-2.5">
                        <Target
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsPassMarks", {
                            passing: passingMarksNum ?? 0,
                            total: totalMarksNum ?? 0,
                          })}
                        </span>
                      </div>
                    ) : null}
                    {attemptsLines.map((line, li) => (
                      <div
                        key={`e-${li}-${line}`}
                        className="flex items-center gap-2.5"
                      >
                        <ListOrdered
                          className="size-4 shrink-0 text-[#94A3B8]"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled
                    className="mt-5 w-full cursor-not-allowed rounded-lg bg-[#F1F5F9] py-3 text-center text-sm font-semibold text-[#94A3B8] sm:mt-6"
                  >
                    {t("examsExpiredClosed")}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {locked.length > 0 ? (
        <section className="space-y-4 sm:space-y-5">
          <h2 className="text-lg font-bold tracking-tight text-[#0F172A] sm:text-xl">
            {t("examsLockedTitle")}
          </h2>
          <ul className={gridCls}>
            {locked.map((exam) => {
              const examId = String(exam?.attributes?.id ?? exam?.id ?? "");
              const attrs = looseExamAttrs(exam);
              const title = attrs.title?.trim() || "—";
              const chapterLine = chapterLineForExam(exam, lectures, t);
              const scheduleStr =
                formatExamDate(attrs.start_time ?? null, locale) ??
                formatExamDate(attrs.end_time ?? null, locale);
              const typeLabel = examTypeDisplayLabel(attrs, t);
              const attemptsLines = attemptsSummaryLinesForCourseExam(exam, t);
              const durationMin =
                typeof attrs.duration === "number" &&
                  Number.isFinite(attrs.duration)
                  ? attrs.duration
                  : 0;
              const totalMarksNum =
                typeof attrs.total_marks === "number" &&
                  Number.isFinite(attrs.total_marks)
                  ? attrs.total_marks
                  : null;
              const passingMarksNum =
                typeof attrs.passing_marks === "number" &&
                  Number.isFinite(attrs.passing_marks)
                  ? attrs.passing_marks
                  : null;
              const showPassMarks =
                totalMarksNum != null && passingMarksNum != null;
              const needsActivation = examRequiresCourseActivation(exam, lockedCourse);

              return (
                <li
                  key={examId || title}
                  className={`${cardBase} text-[#64748B]`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold leading-snug text-[#475569] sm:text-lg">
                        {title}
                      </h3>
                      <p className="mt-1.5 text-sm text-[#94A3B8]">
                        {examSubtitle(attrs, courseTitle)}
                      </p>
                    </div>
                    <Lock
                      className="size-5 shrink-0 text-[#94A3B8]"
                      strokeWidth={2}
                      aria-hidden
                    />
                  </div>
                  {needsActivation ? (
                    <div className="mt-3 rounded-lg border border-amber-200/80 bg-amber-50/90 px-3 py-2.5">
                      <p className="text-sm font-semibold text-amber-950">
                        {t("examsActivationRequired")}
                      </p>
                      <p className="mt-1 text-xs font-medium text-amber-900/85">
                        {t("examsPrivateExamHint")}
                      </p>
                      <p className="mt-1 text-xs font-medium text-amber-900/85">
                        {t("examsActivationRequiredSub")}
                      </p>
                      {(() => {
                        const firstCid = attrs.courses?.data?.[0]?.id;
                        const cid =
                          firstCid != null && String(firstCid).trim() !== ""
                            ? String(firstCid)
                            : courseId.trim() || null;
                        return cid ? (
                          <p className="mt-2 text-xs font-semibold text-amber-950">
                            {t("examsCourseIdLabel", { id: cid })}
                          </p>
                        ) : null;
                      })()}
                    </div>
                  ) : null}
                  <div className="mt-4 space-y-2.5 text-sm text-[#94A3B8]">
                    <div className="flex items-center gap-2.5">
                      <BookOpen
                        className="size-4 shrink-0 opacity-80"
                        strokeWidth={2}
                        aria-hidden
                      />
                      <span>{chapterLine}</span>
                    </div>
                    {typeLabel ? (
                      <div className="flex items-center gap-2.5">
                        <Tag
                          className="size-4 shrink-0 opacity-80"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{t("examsTypeLabel", { type: typeLabel })}</span>
                      </div>
                    ) : null}
                    {durationMin > 0 ? (
                      <div className="flex items-center gap-2.5">
                        <Clock
                          className="size-4 shrink-0 opacity-80"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsDurationMinutes", { count: durationMin })}
                        </span>
                      </div>
                    ) : null}
                    {showPassMarks ? (
                      <div className="flex items-center gap-2.5">
                        <Target
                          className="size-4 shrink-0 opacity-80"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsPassMarks", {
                            passing: passingMarksNum ?? 0,
                            total: totalMarksNum ?? 0,
                          })}
                        </span>
                      </div>
                    ) : null}
                    {totalMarksNum != null && !showPassMarks ? (
                      <div className="flex items-center gap-2.5">
                        <FileText
                          className="size-4 shrink-0 opacity-80"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>
                          {t("examsTotalMarks", { count: totalMarksNum })}
                        </span>
                      </div>
                    ) : null}
                    {attemptsLines.map((line, li) => (
                      <div
                        key={`u-${li}-${line}`}
                        className="flex items-center gap-2.5"
                      >
                        <ListOrdered
                          className="size-4 shrink-0 opacity-80"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{line}</span>
                      </div>
                    ))}
                    {scheduleStr ? (
                      <div className="flex items-center gap-2.5">
                        <Calendar
                          className="size-4 shrink-0 opacity-80"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <span>{scheduleStr}</span>
                      </div>
                    ) : null}
                  </div>
                  {needsActivation ? (
                    <button
                      type="button"
                      onClick={() => onRequestQuizActivation(examId, title)}
                      className="mt-5 w-full rounded-xl bg-[#2137D6] px-4 py-3 text-center text-sm font-bold text-white shadow-sm transition hover:bg-[#1a2bb3] sm:mt-6"
                    >
                      {t("examsActivateQuizForAccess")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="mt-5 w-full cursor-not-allowed rounded-lg bg-[#F1F5F9] py-3 text-center text-sm font-semibold text-[#94A3B8] sm:mt-6"
                    >
                      {t("examsNotAvailable")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

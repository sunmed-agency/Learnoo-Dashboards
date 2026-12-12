"use client";

import Link from "next/link";
import { Radio, Users, ArrowLeft, ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { StudentLiveRoom } from "@/src/interfaces/student-live-room.interface";
import {
  getCourseThumbnail,
  getCourseTitle,
  getInstructorDisplayName,
  isEnded,
  isLiveOrStarted,
  isUpcoming,
  normalizeLiveStatus,
} from "@/src/lib/student-live-room";
import { useState } from "react";
import { useLiveJoin } from "@/src/hooks/useLiveJoin";
import dynamic from "next/dynamic";

// The Learnoo live room on LiveKit, loaded only when a session opens.
const LiveKitMeeting = dynamic(() => import("@/components/live/LiveKitMeeting"), { ssr: false });

function formatWhen(iso: string | null | undefined, locale: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

export default function LiveSessionRoomClient({
  room,
}: {
  room: StudentLiveRoom;
  studentName: string;
}) {
  const t = useTranslations("liveSessions");
  const tc = useTranslations("common");
  const tLesson = useTranslations("liveSessions.lesson");
  const locale = useLocale();
  const isRtl = locale === "ar";
  const attrs = room.attributes;
  const status = normalizeLiveStatus(attrs?.status);
  const liveView = isLiveOrStarted(attrs?.status);
  const upcoming = isUpcoming(attrs?.status) || status === "pending";
  const ended = isEnded(attrs?.status);
  const recordingUrl =
    attrs?.recording_url?.trim() ||
    attrs?.playback_url?.trim() ||
    attrs?.video_url?.trim() ||
    null;
  const showRecording = ended && !!recordingUrl;
  // The session is a lesson of its subject: after it, the recording plays there (protected like any lesson).
  const lesson = attrs?.lesson ?? null;

  // Only the join endpoint's token gets anyone into the LiveKit room.
  const join = useLiveJoin(room.id, liveView);
  const [liveKitOpen, setLiveKitOpen] = useState(false);

  const title = attrs?.title?.trim() || t("liveSession");
  const instructor =
    getInstructorDisplayName(attrs) || t("card.unknownInstructor");
  const courseTitle = getCourseTitle(attrs) || t("courseNotAvailable");
  const thumb = getCourseThumbnail(attrs);
  const startedLabel = formatWhen(attrs?.started_at, locale);

  const statusBadge = () => {
    if (liveView) return t("liveBadge");
    if (upcoming) return t("status.upcoming");
    if (ended) return t("status.ended");
    return attrs?.status ?? tc("unknown");
  };

  return (
    <div className="flex min-w-0 flex-col gap-6" dir={isRtl ? "rtl" : "ltr"}>
      <Link
        href={`/${locale}/student/live-sessions`}
        className="inline-flex min-h-[44px] w-fit items-center gap-2 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--primary)]"
      >
        {isRtl ? <ArrowRight size={18} /> : <ArrowLeft size={18} />}
        {t("backToList")}
      </Link>

      {/* Session Header */}
      <header className="flex flex-col gap-3 rounded-2xl border border-[var(--border-color)] bg-white p-3.5 sm:p-6 shadow-sm sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {liveView && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-xs font-bold text-white">
                <span className="size-1.5 animate-pulse rounded-full bg-white" />
                {t("liveBadge")}
              </span>
            )}
            <span className="rounded-full bg-[#F1F5F9] px-2.5 py-1 text-xs font-semibold text-[var(--text-muted)]">
              {statusBadge()}
            </span>
          </div>
          <h1 className="mt-2 text-lg sm:text-2xl font-bold text-[var(--text-dark)] leading-snug">
            {title}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--text-muted)]">{instructor}</p>
          <p className="mt-1 sm:mt-2 text-xs sm:text-sm text-[var(--text-muted)]">{courseTitle}</p>
          {thumb ? (
            <div className="mt-3 max-w-sm overflow-hidden rounded-xl border border-[var(--border-color)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumb}
                alt=""
                className="h-24 w-full object-cover sm:h-32"
              />
            </div>
          ) : null}
          {startedLabel ? (
            <p className="mt-1 text-xs text-[var(--text-placeholder)]">
              {startedLabel}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-[var(--text-muted)]">
          <Users size={16} className="text-[var(--primary)] sm:size-[18px]" />
          <span>
            {typeof attrs?.max_students === "number"
              ? `${attrs.max_students} ${t("maxStudentsLabel")}`
              : "—"}
          </span>
        </div>
      </header>

      {/* Live — the Learnoo room on LiveKit, full screen like a meeting app */}
      {liveView ? (
        <section className="overflow-hidden rounded-2xl border border-[var(--border-color)] shadow-sm">
          {join.status === "ready" && liveKitOpen ? (
            <div className="fixed inset-0 z-[120] bg-[#0B1220]">
              <LiveKitMeeting roomId={room.id} initial={join.data} onExit={() => { setLiveKitOpen(false); join.retry(); }} />
            </div>
          ) : null}
          <div className="flex min-h-[320px] flex-col items-center justify-center gap-4 bg-slate-900 p-6 text-center text-white sm:min-h-[420px]">
            <Radio className="size-12 text-red-500" />
            <p className="text-lg font-bold">{title}</p>
            {join.status === "ready" ? (
              <button type="button" onClick={() => setLiveKitOpen(true)} className="rounded-xl bg-[var(--primary)] px-6 py-3 text-base font-bold">
                {isRtl ? "ادخل المحاضرة المباشرة" : "Join the live session"}
              </button>
            ) : join.status === "refused" ? (
              <>
                <p className="max-w-md text-sm sm:text-base">{join.error.message}</p>
                <button type="button" onClick={join.retry} className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-bold">
                  {isRtl ? "حاول تاني" : "Try again"}
                </button>
              </>
            ) : (
              <p className="text-sm">{isRtl ? "جارٍ تجهيز المحاضرة المباشرة…" : "Preparing the live session…"}</p>
            )}
          </div>
        </section>
      ) : null}

      {/* Upcoming */}
      {upcoming && !liveView ? (
        <section className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-[var(--border-color)] bg-white px-6 py-16 text-center shadow-sm">
          <Radio className="size-12 text-[var(--primary)]" />
          <p className="max-w-md text-sm font-medium text-[var(--text-dark)]">
            {t("upcomingMessage")}
          </p>
          {startedLabel ? (
            <p className="text-xs text-[var(--text-muted)]">{startedLabel}</p>
          ) : null}
        </section>
      ) : null}

      {/* Ended */}
      {ended && !liveView ? (
        <section className="rounded-2xl border border-[var(--border-color)] bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--text-dark)]">
            {t("sessionEnded")}
          </h2>
          {lesson?.has_video ? (
            <Link
              href={`/${locale}/student/courses/watch/${lesson.id}`}
              className="mt-4 inline-flex items-center justify-center rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-white hover:opacity-90"
            >
              {tLesson("watchLesson")}
            </Link>
          ) : lesson ? (
            <p className="mt-3 text-sm text-[var(--text-muted)]">{tLesson("studentEnded")}</p>
          ) : showRecording ? (
            <a
              href={recordingUrl!}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex items-center justify-center rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-white hover:opacity-90"
            >
              {t("watchRecording")}
            </a>
          ) : (
            <p className="mt-3 text-sm text-[var(--text-muted)]">
              {t("endedNoRecording")}
            </p>
          )}
        </section>
      ) : null}

      {/* Unknown status */}
      {!liveView && !upcoming && !ended ? (
        <section className="rounded-2xl border border-[var(--border-color)] bg-white p-6 text-sm text-[var(--text-muted)] shadow-sm">
          <p>{attrs?.description?.trim() || tc("na")}</p>
        </section>
      ) : null}
    </div>
  );
}

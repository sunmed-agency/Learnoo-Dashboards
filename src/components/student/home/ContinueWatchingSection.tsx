"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, KeyRound, Lock, Play } from "lucide-react";
import { StudentCourseActivationModal } from "@/components/student/StudentCourseActivationModal";
import { useLocale, useTranslations } from "next-intl";
import { IUserProgress } from "@/src/interfaces/progress.interface";
import { isChapterHiddenFromStudent } from "@/src/lib/student-chapter-access";
import type { Chapter } from "@/src/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { getCourseById } from "@/src/services/student/course.service";
import { ICourse } from "@/src/interfaces/courses.interface";

/** How many in-progress lessons the row shows. */
const MAX_ITEMS = 10;

const durationToSeconds = (duration?: string) => {
  if (!duration) return 0;
  const parts = duration.split(":").map(Number);
  if (parts.length === 2) {
    const [minutes = 0, seconds = 0] = parts;
    return minutes * 60 + seconds;
  }
  if (parts.length === 3) {
    const [hours = 0, minutes = 0, seconds = 0] = parts;
    return hours * 3600 + minutes * 60 + seconds;
  }
  return 0;
};

const formatSeconds = (seconds = 0) => {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
};

/** Shown when neither the lesson nor the course has an image (inline: src/ is not scanned by Tailwind). */
const COVER_FALLBACK =
  "radial-gradient(ellipse 70% 90% at 85% 10%, #3550F0 0%, transparent 60%), radial-gradient(ellipse 55% 70% at 5% 100%, rgba(232,118,106,0.55) 0%, transparent 60%), linear-gradient(135deg, #0A1033 0%, #141C66 55%, #1F33C4 100%)";

/** The row moves to the next lesson on its own this often. */
const AUTO_ADVANCE_MS = 4000;
/** After the student moves the row by hand, it waits this long before moving on its own again. */
const RESUME_AFTER_MS = 5000;
/** How long one move to the next card takes. */
const SLIDE_MS = 520;
/** A mouse press only becomes a drag after the pointer travels this far, so plain clicks still work. */
const DRAG_THRESHOLD_PX = 6;
/** A short drag (less than half a card) still moves one card when it is longer than this. */
const DRAG_FLICK_PX = 40;
const SNAP_TYPE = "x mandatory";

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const centerX = (node: Element) => {
  const r = node.getBoundingClientRect();
  return r.left + r.width / 2;
};

/** Index of the card closest to the middle of the row. */
const nearestCard = (el: HTMLElement) => {
  const mid = centerX(el);
  let best = 0;
  let bestDist = Infinity;
  Array.from(el.children).forEach((child, i) => {
    const d = Math.abs(centerX(child) - mid);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
};

/** How far the row has to scroll for card `index` to sit in the middle (null when there is no such card). */
const offsetToCenter = (el: HTMLElement, index: number) => {
  const card = el.children[index];
  return card ? centerX(card) - centerX(el) : null;
};

/**
 * When the row has drifted into an outer copy of the lessons, shifts it by whole copies so the
 * same lesson of the middle copy takes its place. The cards are identical, so nothing visibly
 * moves. Returns the new middle card, or null when the row already was on the middle copy.
 */
const hopIntoMiddleCopy = (el: HTMLElement, loopStart: number, loopCount: number) => {
  const index = nearestCard(el);
  if (index >= loopStart && index < loopStart + loopCount) return null;
  const same = loopStart + ((((index - loopStart) % loopCount) + loopCount) % loopCount);
  const from = el.children[index];
  const to = el.children[same];
  if (!from || !to) return null;
  el.scrollLeft += centerX(to) - centerX(from);
  return same;
};

export default function ContinueWatchingSection({
  progress,
}: {
  progress?: IUserProgress[] | null;
}) {
  const [courseById, setCourseById] = useState<Record<string, ICourse | null>>({});

  const t = useTranslations("students.home.continueWatching");
  const locale = useLocale();

  // A chapter the server marks as not published (or still scheduled) must never
  // surface in the student UI, so only lessons that are actually visible are listed
  // (newest first, as the API returns them).
  const list = useMemo(
    () =>
      (Array.isArray(progress) ? progress : [])
        .filter((entry) => {
          const chapterData = entry?.attributes?.chapter?.data;
          if (!chapterData?.attributes) return false;
          return !isChapterHiddenFromStudent(chapterData as unknown as Chapter);
        })
        .slice(0, MAX_ITEMS),
    [progress],
  );

  // One request per course (not per lesson) for the course titles / images.
  const courseIdsKey = useMemo(
    () =>
      Array.from(
        new Set(
          list
            .map((e) => e.attributes.chapter.data.attributes.course_id)
            .filter((id) => id != null)
            .map(String),
        ),
      ).join(","),
    [list],
  );

  useEffect(() => {
    if (!courseIdsKey) return;
    let cancelled = false;
    Promise.all(
      courseIdsKey.split(",").map(async (id) => {
        const res = await getCourseById(id);
        const course = (res?.data?.data ?? res?.data ?? null) as ICourse | null;
        return [id, course] as const;
      }),
    ).then((pairs) => {
      if (!cancelled) setCourseById(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, [courseIdsKey]);

  // ---- Row of several lessons: moves on its own, the card in the middle is bigger.
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  // A closed lesson (no activation yet, or its views used up) can be activated from its card.
  const [activation, setActivation] = useState<{ id: string; title: string } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  /** True for a moment while the row hops between copies, so the size change is not animated. */
  const [noAnim, setNoAnim] = useState(false);
  /** requestAnimationFrame id of the running slide (0 = the row is not sliding). */
  const tweenRef = useRef(0);
  const hoverRef = useRef(false);
  const focusRef = useRef(false);
  const touchRef = useRef(false);
  /** The row does not move on its own before this time (performance.now()). */
  const holdUntilRef = useRef(0);
  /** A mouse drag ends with a click on whatever is under the pointer; that one click is ignored. */
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef(0);
  const dragRef = useRef({ active: false, moved: false, pointerId: -1, startX: 0, lastX: 0, startIndex: 0 });
  const isRow = list.length > 1;
  const isRtl = locale === "ar";

  // Endless loop: the lessons are rendered several times in a row (A A A). The row starts on the
  // middle copy; whenever it drifts into another copy it jumps (instantly, invisibly) to the same
  // card in the middle copy, so the first lesson always follows the last one and there is never
  // an empty space at either end. Two lessons alone are too narrow for a wide screen, so they
  // get five copies instead of three.
  const loopCount = list.length;
  const copies = loopCount >= 3 ? 3 : 5;
  const middleCopy = Math.floor(copies / 2);
  const loopStart = middleCopy * loopCount;

  const holdAutoplay = useCallback((ms: number = RESUME_AFTER_MS) => {
    holdUntilRef.current = performance.now() + ms;
  }, []);

  /** Stops a running slide (the student took over) and gives the row its snapping back. */
  const stopSlide = useCallback(() => {
    if (tweenRef.current) cancelAnimationFrame(tweenRef.current);
    tweenRef.current = 0;
    const el = scrollerRef.current;
    if (el) el.style.scrollSnapType = SNAP_TYPE;
  }, []);

  const hopToMiddle = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const same = hopIntoMiddleCopy(el, loopStart, loopCount);
    if (same == null) return;
    setNoAnim(true);
    setActiveIndex(same);
    requestAnimationFrame(() => requestAnimationFrame(() => setNoAnim(false)));
  }, [loopStart, loopCount]);

  /**
   * Brings the card `offset` places after the middle one to the middle (0 = settle on the nearest,
   * 1 = next, -1 = previous). The slide is animated here, frame by frame, with snapping switched
   * off meanwhile, so it does not depend on the smooth scrolling of the browser.
   */
  const moveBy = useCallback(
    (offset: number) => {
      const el = scrollerRef.current;
      if (!el) return;
      if (tweenRef.current) cancelAnimationFrame(tweenRef.current);
      tweenRef.current = 0;
      el.style.scrollSnapType = "none";
      hopToMiddle();
      const delta = offsetToCenter(el, nearestCard(el) + offset);
      if (delta == null || Math.abs(delta) < 1 || prefersReducedMotion()) {
        if (delta != null) el.scrollLeft += delta;
        el.style.scrollSnapType = SNAP_TYPE;
        return;
      }
      const from = el.scrollLeft;
      const startedAt = performance.now();
      const frame = (now: number) => {
        const progress = Math.min(1, Math.max(0, now - startedAt) / SLIDE_MS);
        el.scrollLeft = from + delta * (1 - Math.pow(1 - progress, 3));
        if (progress < 1) {
          tweenRef.current = requestAnimationFrame(frame);
        } else {
          tweenRef.current = 0;
          el.style.scrollSnapType = SNAP_TYPE;
        }
      };
      tweenRef.current = requestAnimationFrame(frame);
    },
    [hopToMiddle],
  );

  // Start on the first lesson of the middle copy.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !isRow) return;
    const frame = requestAnimationFrame(() => {
      const delta = offsetToCenter(el, loopStart);
      if (delta != null) el.scrollLeft += delta;
      setActiveIndex(loopStart);
    });
    return () => cancelAnimationFrame(frame);
  }, [isRow, loopStart]);

  // Track the middle card; once the row settles in an outer copy, hop back to the middle copy.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !isRow) return;
    let frame = 0;
    let settleTimer = 0;
    const measure = () => {
      frame = 0;
      // A mouse drag can go on for as long as the student likes, so it hops while it moves.
      if (dragRef.current.active && dragRef.current.moved) hopToMiddle();
      setActiveIndex(nearestCard(el));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (!tweenRef.current && !dragRef.current.moved) hopToMiddle();
      }, 160);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
    };
  }, [isRow, hopToMiddle]);

  // The next card comes to the middle every few seconds, always in the same direction.
  // It waits while the pointer is over the row, while the student drags / touches / tabs through
  // it, while the tab is hidden, and it never runs for students who asked for reduced motion.
  useEffect(() => {
    if (!isRow) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let id = 0;
    const tick = () => {
      if (
        document.hidden ||
        hoverRef.current ||
        focusRef.current ||
        touchRef.current ||
        dragRef.current.active ||
        tweenRef.current ||
        performance.now() < holdUntilRef.current
      )
        return;
      moveBy(1);
    };
    const restart = () => {
      window.clearInterval(id);
      id = reduced.matches ? 0 : window.setInterval(tick, AUTO_ADVANCE_MS);
    };
    restart();
    reduced.addEventListener("change", restart);
    return () => {
      window.clearInterval(id);
      reduced.removeEventListener("change", restart);
    };
  }, [isRow, moveBy]);

  useEffect(
    () => () => {
      if (tweenRef.current) cancelAnimationFrame(tweenRef.current);
      window.clearTimeout(suppressTimerRef.current);
    },
    [],
  );

  /** Arrow buttons and keyboard arrows. */
  const step = (offset: number) => {
    holdAutoplay();
    moveBy(offset);
  };

  // ---- Dragging the row with the mouse (touch screens and trackpads scroll it natively).
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    stopSlide();
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      lastX: e.clientX,
      startIndex: nearestCard(e.currentTarget),
    };
  };

  const finishDrag = (el: HTMLDivElement, clientX: number) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    drag.active = false;
    if (!drag.moved) return;
    drag.moved = false;
    el.style.cursor = "grab";
    if (el.hasPointerCapture(drag.pointerId)) el.releasePointerCapture(drag.pointerId);
    suppressClickRef.current = true;
    window.clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 300);
    holdAutoplay();
    // Settle on the nearest card; a short drag that did not reach the next card still moves one.
    const travelled = clientX - drag.startX;
    const sameCard = (nearestCard(el) - drag.startIndex) % loopCount === 0;
    const towardsNext = travelled > 0 === isRtl;
    moveBy(sameCard && Math.abs(travelled) > DRAG_FLICK_PX ? (towardsNext ? 1 : -1) : 0);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const el = e.currentTarget;
    if ((e.buttons & 1) === 0) {
      // The button was released somewhere the row did not see.
      finishDrag(el, e.clientX);
      return;
    }
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.startX) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      el.setPointerCapture(drag.pointerId);
      el.style.scrollSnapType = "none";
      el.style.cursor = "grabbing";
    }
    el.scrollLeft -= e.clientX - drag.lastX;
    drag.lastX = e.clientX;
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerId === dragRef.current.pointerId) finishDrag(e.currentTarget, e.clientX);
  };

  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    // The left arrow always brings the card on the left: the next one in Arabic, the previous one in English.
    step((e.key === "ArrowLeft") === isRtl ? 1 : -1);
  };

  if (!list.length) return null;

  /** `clone` marks the repeated copies of the row: they stay out of the keyboard tab order. */
  const renderCard = (entry: IUserProgress, wide: boolean, clone = false) => {
    const linkTabIndex = clone ? -1 : undefined;
    const lastChapter = entry.attributes.chapter.data.attributes;
    const chapterProgressId = entry.attributes.chapter.data.id;
    const course = courseById[String(lastChapter.course_id)] ?? null;

    const watchedSeconds = entry.attributes?.progress_seconds ?? 0;
    const totalSeconds = durationToSeconds(lastChapter?.duration);
    const progressPercent = totalSeconds ? Math.min((watchedSeconds / totalSeconds) * 100, 100) : 0;

    const videoSrc = lastChapter.video ?? "";
    // `video_ready` covers both real HLS and the temporary original-file
    // fallback (see ChapterResource on the backend) — requiring
    // video_status === "ready" on top of it would block resuming a lesson
    // that's watchable right now via the fallback stream.
    const canContinue =
      lastChapter.watch_access_state === "available" &&
      lastChapter.video_ready &&
      Boolean(videoSrc) &&
      chapterProgressId != null;
    const watchHref = canContinue ? `/${locale}/student/courses/watch/${chapterProgressId}` : null;
    const canActivate =
      chapterProgressId != null &&
      (lastChapter.watch_access_state === "activation_required" ||
        lastChapter.watch_access_state === "view_limit_reached");
    const unavailableMessage =
      lastChapter.watch_access_state === "activation_required"
        ? t("activationRequired")
        : lastChapter.watch_access_state === "view_limit_reached"
          ? t("viewLimitReached")
          : t("notPublished");
    // The lesson image (or the course image) instead of a black video frame.
    const coverSrc =
      lastChapter.thumbnail?.trim() ||
      (course?.attributes as { thumbnail?: string | null } | undefined)?.thumbnail?.trim() ||
      "";

    return (
      <div
        className={`h-full rounded-xl p-3 sm:p-4 ${wide ? "grid grid-cols-1 gap-4 lg:grid-cols-[380px_1fr] lg:items-center" : "flex flex-col gap-3"}`}
        style={{ background: "#F7F8FA" }}
      >
        <div className={`relative w-full min-w-0 overflow-hidden rounded-2xl bg-[#0A1033]`}>
          <div className="relative aspect-video w-full">
            {watchHref ? (
              coverSrc ? (
                // eslint-disable-next-line @next/next/no-img-element -- remote API URLs
                <img src={coverSrc} alt={lastChapter.title || ""} loading="lazy" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <div className="absolute inset-0" style={{ background: COVER_FALLBACK }} aria-hidden />
              )
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-800 px-4 text-center text-xs font-medium text-white/80">
                <Lock className="size-6" aria-hidden />
                <span>{unavailableMessage}</span>
              </div>
            )}

            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />

            <div className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-md sm:bottom-3 sm:left-3 sm:px-3">
              {lastChapter.duration}
            </div>

            {watchHref ? (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="flex size-14 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white/90 p-3 shadow-lg transition duration-300 active:scale-95 sm:hover:scale-105">
                  <Link href={watchHref} tabIndex={linkTabIndex} draggable={false} className="flex items-center justify-center" aria-label={t("continue")}>
                    <Play size={24} fill="currentColor" className="ms-0.5 text-[var(--primary)] rtl:ms-0 rtl:me-0.5" />
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className={`flex w-full min-w-0 flex-col justify-center gap-1`}>
          <p className="truncate text-sm font-medium text-[var(--text-muted)]">{course?.attributes.title}</p>

          <h3 className={`font-bold leading-snug text-[var(--text-dark)] ${wide ? "text-base sm:text-lg" : "line-clamp-1 text-base"}`}>
            {lastChapter.title}
          </h3>

          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{formatSeconds(watchedSeconds)}</span>
              <span>{lastChapter?.duration || "0:00"}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-gray-200">
              <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${progressPercent}%` }} />
            </div>
          </div>

          {watchHref ? (
            <Link
              href={watchHref}
              tabIndex={linkTabIndex}
              draggable={false}
              className={`mt-3 inline-flex h-11 min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-sm font-medium text-white transition hover:opacity-90 ${wide ? "sm:w-auto" : ""}`}
            >
              <Play size={15} />
              {t("continue")}
            </Link>
          ) : canActivate ? (
            <>
              <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-600">
                <Lock size={14} className="mt-0.5 shrink-0" aria-hidden />
                {unavailableMessage}
              </p>
              <button
                type="button"
                tabIndex={linkTabIndex}
                onClick={() => setActivation({ id: String(chapterProgressId), title: lastChapter.title ?? "" })}
                className={`mt-2 inline-flex h-11 min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-sm font-medium text-white transition hover:opacity-90 ${wide ? "sm:w-auto" : ""}`}
              >
                <KeyRound size={15} aria-hidden />
                {t("activateLesson")}
              </button>
            </>
          ) : (
            <span
              className={`mt-3 inline-flex h-11 min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-slate-100 px-4 text-sm font-medium text-slate-600 ${wide ? "sm:w-auto" : ""}`}
            >
              <Lock size={15} />
              {unavailableMessage}
            </span>
          )}
        </div>
      </div>
    );
  };

  const arrowStyle: CSSProperties = {
    width: 40,
    height: 40,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    border: "1px solid var(--border-color)",
    background: "#fff",
    color: "var(--text-dark)",
    cursor: "pointer",
  };

  return (
    <section className="rounded-2xl border border-[var(--border-color)] bg-white px-4 py-4 shadow-sm sm:px-6 sm:py-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-[var(--text-dark)]">{t("title")}</h2>
        {isRow ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label={t("previous")}
              title={t("previous")}
              className="transition hover:bg-gray-50 active:scale-95"
              style={arrowStyle}
            >
              {isRtl ? <ChevronRight size={20} aria-hidden /> : <ChevronLeft size={20} aria-hidden />}
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label={t("next")}
              title={t("next")}
              className="transition hover:bg-gray-50 active:scale-95"
              style={arrowStyle}
            >
              {isRtl ? <ChevronLeft size={20} aria-hidden /> : <ChevronRight size={20} aria-hidden />}
            </button>
          </div>
        ) : null}
      </div>

      {list.length === 1 ? (
        renderCard(list[0], true)
      ) : (
        // Several lessons: an endless row that moves on its own in one direction, no visible bar.
        // It can be dragged with the mouse, swiped on phones, scrolled with a trackpad and moved
        // with the arrow buttons or the keyboard arrows. The card in the middle grows.
        <div
          ref={scrollerRef}
          role="group"
          aria-roledescription="carousel"
          aria-label={t("title")}
          tabIndex={0}
          className="flex gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{
            scrollSnapType: SNAP_TYPE,
            WebkitOverflowScrolling: "touch",
            paddingTop: 14,
            paddingBottom: 18,
            cursor: "grab",
            userSelect: "none",
            WebkitUserSelect: "none",
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") hoverRef.current = true;
          }}
          onPointerLeave={() => {
            hoverRef.current = false;
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onLostPointerCapture={onPointerEnd}
          onClickCapture={onClickCapture}
          onDragStart={(e) => e.preventDefault()}
          onWheel={() => {
            stopSlide();
            holdAutoplay();
          }}
          onTouchStart={() => {
            touchRef.current = true;
            stopSlide();
          }}
          onTouchEnd={() => {
            touchRef.current = false;
            holdAutoplay();
          }}
          onTouchCancel={() => {
            touchRef.current = false;
            holdAutoplay();
          }}
          onFocusCapture={(e) => {
            // Only keyboard focus holds the row; a mouse click on a card must not freeze it.
            if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) focusRef.current = true;
          }}
          onBlurCapture={(e) => {
            if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) {
              focusRef.current = false;
              holdAutoplay();
            }
          }}
          onKeyDown={onKeyDown}
        >
          {Array.from({ length: copies }, (_, copy) => copy)
            .flatMap((copy) => list.map((entry, j) => ({ copy, entry, i: copy * loopCount + j })))
            .map(({ copy, entry, i }) => {
              const active = i === activeIndex;
              const clone = copy !== middleCopy;
              return (
                <div
                  key={`${copy}-${entry.id ?? entry.attributes.chapter.data.id}`}
                  className="shrink-0"
                  aria-hidden={clone || undefined}
                  style={{
                    width: "min(78vw, 300px)",
                    scrollSnapAlign: "center",
                    transform: active ? "scale(1.06)" : "scale(0.92)",
                    opacity: active ? 1 : 0.75,
                    transition: noAnim ? "none" : "transform 450ms cubic-bezier(.2,.8,.2,1), opacity 450ms ease, box-shadow 450ms ease",
                    borderRadius: 12,
                    boxShadow: active ? "0 18px 36px -20px rgba(45,70,232,0.55)" : "none",
                    position: "relative",
                    zIndex: active ? 1 : 0,
                  }}
                >
                  {renderCard(entry, false, clone)}
                </div>
              );
            })}
        </div>
      )}
      <StudentCourseActivationModal
        open={activation !== null}
        onClose={() => setActivation(null)}
        courseId={activation?.id ?? ""}
        courseTitle={activation?.title ?? ""}
        activationItemType="chapter"
        onActivated={() => { window.location.reload(); }}
      />
    </section>
  );
}

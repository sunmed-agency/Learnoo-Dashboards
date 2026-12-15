'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { KeyRound as ViewsKeyIcon, Lock as ViewsLockIcon } from 'lucide-react';
import { StudentCourseActivationModal } from '@/components/student/StudentCourseActivationModal';
import {
  ArrowLeft,
  ChevronDown,
  FileText,
  Loader2,
  Lock,
  Maximize2,
  MessageCircle,
  Minimize2,
  Play,
  RotateCcw,
  Send,
  ZoomIn,
  ZoomOut,
  Mic,
  Square,
  Trash2,
  Camera,
  Clock,
  Layers,
  ClipboardList,
  NotebookPen,
  Video,
  Users,
  Library,
  Eye,
  UserRound,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { isIOSDevice } from '@/src/lib/video-stream-detect';
import { captureDiscussionScreenshot } from '@/src/lib/discussion-screenshot';
import { useChapterViewRecording } from '@/src/hooks/useChapterViewRecording';
import type { Chapter, Quiz } from '@/src/types';
import { api, ApiError, API_BASE_URL } from '@/src/lib/api';
import { quizStudentMustActivateOrReactivate } from '@/src/lib/student-quiz-activation-lock';
import { buildStudentStartExamHref } from '@/src/lib/student-start-exam-href';
import {
  buildDiscussionTree,
  discussionAuthorName,
  discussionContent,
  discussionCreatedAt,
  discussionKey,
  discussionMoment,
  discussionReplies,
  discussionTypeLabel,
  normalizeDiscussions,
  type WatchDiscussionItem,
} from '@/components/student/watch/watchChapterDiscussionUtils';
import { isNoVideoUrl, isStudentChapterPdfVisible, isStudentChapterVideoPlayable } from '@/src/lib/student-chapter-access';
import PdfPreviewModal from './PdfPreviewModal';
import type { WatermarkResolution } from '@/src/lib/watermark-from-features';
import { HlsVideoPlayer } from '@/components/student/watch/HlsVideoPlayer';
import ViewMeterOverlay from '@/components/student/watch/ViewMeterOverlay';
import { AuthorRoleBadge } from '@/components/student/AuthorRoleBadge';
import { ReactionChips, ReactionPickerButton, useDiscussionReactions } from '@/components/discussions/DiscussionReactions';
import { useTx } from '@/src/lib/ui-text';

type ChapterAttachment = NonNullable<Chapter['attributes']['attachments']>[number];

function attachmentsWithPath(chapter: Chapter): ChapterAttachment[] {
  const list = chapter.attributes.attachments ?? [];
  return list.filter((a) => Boolean(a.attributes?.path?.trim()));
}

function isPdfAttachment(a: ChapterAttachment): boolean {
  const ext = a.attributes?.extension?.toLowerCase() ?? '';
  const path = a.attributes?.path?.toLowerCase() ?? '';
  const name = a.attributes?.name?.toLowerCase() ?? '';
  return ext === 'pdf' || path.endsWith('.pdf') || name.endsWith('.pdf');
}

function firstPdfUrl(chapter: Chapter): string | null {
  for (const a of attachmentsWithPath(chapter)) {
    if (isPdfAttachment(a)) {
      const p = a.attributes?.path?.trim();
      if (p) return p;
    }
  }
  return null;
}

function formatDiscussionTime(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

function formatMomentSeconds(sec: number | null): string | null {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return null;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${m}:${pad(s)}`;
}

function chapterQuizzes(chapter: Chapter): Quiz[] {
  const raw = chapter.attributes.quizzes;
  return Array.isArray(raw) ? raw : [];
}

interface DiscussionNodeProps {
  discussion: WatchDiscussionItem;
  isReply?: boolean;
  locale: string;
  t: (key: string, params?: Record<string, string | number | Date>) => string;
  replyToId: string | number | null;
  setReplyToId: (id: string | number | null) => void;
  replyText: string;
  setReplyText: (text: string) => void;
  replySubmitting: boolean;
  onSubmitReply: (parentId: string | number, moment?: number | null) => void;
  onPreviewImage: (url: string) => void;
}

function DiscussionNode({
  discussion,
  isReply = false,
  locale,
  t,
  replyToId,
  setReplyToId,
  replyText,
  setReplyText,
  replySubmitting,
  onSubmitReply,
  onPreviewImage,
}: DiscussionNodeProps) {
  const tx = useTx();
  const d = discussion;
  const content = discussionContent(d);
  const author = discussionAuthorName(d) ?? t('anonymousUser');
  const created = formatDiscussionTime(discussionCreatedAt(d), locale);
  const momentSec = discussionMoment(d);
  const momentLabel = formatMomentSeconds(momentSec);
  const typeTag = discussionTypeLabel(d);
  const isQuestion = typeTag === 'question';
  const replies = discussionReplies(d);
  const discussionType = d.attributes?.type;
  const imageUrl = d.attributes?.image;
  const _duration = d.attributes?.duration;
  const [repliesOpen, setRepliesOpen] = useState(false);
  // Emoji reactions like WhatsApp: staff and students react to each other's messages.
  const { reactions, mine, react } = useDiscussionReactions(d);

  // Detect voice discussions based on actual API structure
  const isVoice = discussionType === 'voice';
  const voiceUrl = isVoice ? content : null;

  return (
    <article
      id={`discussion-${d.id}`}
      className={`${isReply
        ? 'mt-3 rounded-xl bg-slate-800/30 p-3.5 ring-1 ring-white/5 shadow-sm transition-all hover:bg-slate-800/40'
        : 'rounded-xl border border-slate-700/80 bg-slate-900/50 p-3.5 shadow-sm sm:p-4'
        }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2D43D1] to-[#6b7fee] font-bold text-white shadow-inner ${isReply ? 'size-8 text-[10px]' : 'size-10 text-xs'
              }`}
          >
            {author
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase())
              .join('') || '•'}
          </div>
          <div className="min-w-0">
            <p className={`flex flex-wrap items-center gap-2 font-semibold text-slate-100 ${isReply ? 'text-[13px]' : 'text-sm'}`}>
              <span className="break-words">{author}</span>
              <AuthorRoleBadge role={d.attributes?.user?.data?.attributes?.role} dark />
              {created ? <span className="font-normal text-slate-500"> • {created}</span> : null}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {isVoice && (
                <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-300">
                  <Mic className="size-2.5" />
                  {tx("Voice")}
                </span>
              )}
              {!isVoice && !isReply && (
                <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${isQuestion ? 'bg-orange-500/20 text-orange-300' : 'bg-[#2D43D1]/25 text-[#93B4FF]'}`}>
                  {isQuestion ? t('badgeQuestion') : t('badgeComment')}
                </span>
              )}
              {momentLabel && !isReply && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-700/60 px-1.5 py-0.5 text-[9px] font-semibold text-slate-400">
                  <Play className="size-2.5" fill="currentColor" />
                  {momentLabel}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {isVoice && voiceUrl ? (
        <div className="mt-3">
          <audio
            controls
            src={voiceUrl}
            className="h-9 w-full rounded-lg opacity-90"
          />
        </div>
      ) : !isVoice && content ? (
        <p className={`mt-3 leading-relaxed text-slate-300 ${isReply ? 'text-[13px]' : 'text-sm'}`}>{content}</p>
      ) : null}

      {imageUrl && (
        <button
          type="button"
          onClick={() => onPreviewImage(imageUrl)}
          className="mt-3 block overflow-hidden rounded-lg border border-slate-700 hover:border-[#2D43D1] transition-colors"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl.startsWith('http') ? imageUrl : `${API_BASE_URL}/storage/${imageUrl}`}
            alt="Discussion screenshot"
            className="max-h-48 w-auto rounded-lg object-cover"
          />
        </button>
      )}

      <ReactionChips reactions={reactions} onToggle={react} dark />

      <div className="mt-3 flex items-center gap-4">
        <button
          type="button"
          onClick={() => {
            setReplyToId(replyToId === d.id ? null : d.id ?? null);
            setReplyText('');
          }}
          className="text-xs font-semibold text-slate-400 transition-colors hover:text-white"
        >
          {t('reply')}
        </button>
        <ReactionPickerButton mine={mine} onPick={react} title={tx("React")} dark />
        {replies.length > 0 && (
          <button
            type="button"
            onClick={() => setRepliesOpen((o) => !o)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 transition-colors hover:text-white"
          >
            <ChevronDown
              className={`size-3 shrink-0 transition-transform ${repliesOpen ? 'rotate-180' : ''}`}
            />
            {repliesOpen
              ? t('hideRepliesCount', { count: replies.length })
              : t('showRepliesCount', { count: replies.length })}
          </button>
        )}
      </div>

      {replyToId === d.id && (
        <div className="mt-4 space-y-3 rounded-lg bg-black/30 p-3 ring-1 ring-slate-800">
          <textarea
            rows={2}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            disabled={replySubmitting}
            placeholder={t('replyPlaceholder')}
            className="w-full resize-none rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#2D43D1] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReplyToId(null)}
              className="px-3 py-1 text-xs font-semibold text-slate-400 hover:text-white"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={() => void onSubmitReply(d.id!, d.attributes?.moment)}
              disabled={replySubmitting || !replyText.trim()}
              className="rounded-md bg-[#2D43D1] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
            >
              {replySubmitting ? <Loader2 className="size-3 animate-spin" /> : t('postReply')}
            </button>
          </div>
        </div>
      )}

      {replies.length > 0 && repliesOpen && (
        <div className="mt-4 border-s-2 border-slate-700/30 ps-3 sm:ps-5 ms-2 sm:ms-3">
          {replies.map((r, ri) => (
            <DiscussionNode
              key={discussionKey(r, ri)}
              discussion={r}
              isReply={true}
              locale={locale}
              t={t}
              replyToId={replyToId}
              setReplyToId={setReplyToId}
              replyText={replyText}
              setReplyText={setReplyText}
              replySubmitting={replySubmitting}
              onSubmitReply={onSubmitReply}
              onPreviewImage={onPreviewImage}
            />
          ))}
        </div>
      )}
    </article>
  );
}

export default function ChapterWatchView({
  chapterId,
  chapter,
  loadError,
  lectureChapters,
  lectureTitle,
  watchAccessDenied,
  courseLocked,
  initialWatermarkResolution,
  course = null,
}: {
  chapterId: string;
  chapter: Chapter | null;
  loadError: string | null;
  lectureChapters: Chapter[];
  lectureTitle: string;
  /** Server says `can_watch` is false — user cannot use this chapter URL to stream. */
  watchAccessDenied: boolean;
  /** Whether the parent course is locked */
  courseLocked: boolean;
  /** From server `GET /v1/feature` + bucket resolution; used until client query settles. */
  initialWatermarkResolution?: WatermarkResolution | null;
  /** The parent course (banner: title, thumbnail, instructor, lecture count). */
  course?: { id?: string | number; attributes?: Record<string, unknown> } | null;
}) {
  const tx = useTx();
  const locale = useLocale();
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const router = useRouter();
  const tDetails = useTranslations('courses.studentDetails');
  const t = useTranslations('courses.studentWatch');

  const [showPdf, setShowPdf] = useState(false);
  // A PDF-only lesson (a ملزمة) opened from the lessons list: it has no video
  // to play, so it opens its file here instead of showing a lock.
  const [lessonPdf, setLessonPdf] = useState<Chapter | null>(null);
  const [discussionsOpen, setDiscussionsOpen] = useState(true);
  /** Side card tab: the lecture's lessons or the discussions. */
  const [sideTab, setSideTab] = useState<'lessons' | 'discussions'>('lessons');
  const [composerText, setComposerText] = useState('');
  const [composerSubmitting, setComposerSubmitting] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [clientPlaybackBlocked, setClientPlaybackBlocked] = useState(false);
  const [playbackBlockMessage, setPlaybackBlockMessage] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPdfFullscreen, setIsPdfFullscreen] = useState(false);
  const [pdfScale, setPdfScale] = useState(1.0);
  const [isMobile, setIsMobile] = useState(false);
  const [replyToId, setReplyToId] = useState<string | number | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  // Theater mode (wider player). Persisted in localStorage so the user's preference is remembered.
  const [theaterMode, setTheaterMode] = useState(false);
  // Store videoSrc in state to prevent iframe reload on discussion updates
  // Only updates when chapter.id changes, not on every chapter object refresh
  const [stableVideoSrc, setStableVideoSrc] = useState<string>('');
  const videoChapterIdRef = useRef<string | number | undefined>(undefined);
  // Image preview modal
  const [previewImageUrl, setPreviewImageUrl] = useState<string | undefined>(undefined);
  // Composer mode: 'text' | 'voice'
  const [composerMode, setComposerMode] = useState<'text' | 'voice'>('text');
  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hlsVideoRef = useRef<HTMLVideoElement | null>(null);
  /** Ref to the <div> wrapping <HlsVideoPlayer> — used as the Level 2 capture target. */
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const pdfPanelRef = useRef<HTMLDivElement | null>(null);
  const [currentVideoMoment, setCurrentVideoMoment] = useState<number>(0);
  /**
   * Snapshot of the video `moment` captured the moment the user clicks
   * "Ask about this moment". Used at submit time so the comment is anchored
   * to the moment the user wanted to ask about — not to whenever they
   * finished typing.
   */
  const [composerMoment, setComposerMoment] = useState<number | null>(null);
  /**
   * Frame captured at the moment the user clicks "Ask about this moment".
   * Sent on submit in the `image` FormData key. Null means no fresh frame
   * could be extracted (e.g., video not ready or canvas tainted).
   */
  const [composerFrameFile, setComposerFrameFile] = useState<File | null>(null);
  const [frameDismissed, setFrameDismissed] = useState(false);
  /** True while the async 3-level capture pipeline is running. */
  const [isCapturingMoment, setIsCapturingMoment] = useState(false);
  /**
   * Monotonic id for capture runs. Bumped whenever the composer closes, the
   * chapter changes, or the user attaches an image manually — a still-pending
   * pipeline from an older run sees a mismatched id and discards its result
   * instead of clobbering newer state.
   */
  const captureSessionRef = useRef(0);
  /** Live mirrors so async capture callbacks read fresh values, not stale closures. */
  const frameDismissedRef = useRef(false);
  const composerFrameFileRef = useRef<File | null>(null);
  useEffect(() => {
    frameDismissedRef.current = frameDismissed;
  }, [frameDismissed]);
  useEffect(() => {
    composerFrameFileRef.current = composerFrameFile;
  }, [composerFrameFile]);

  const [framePreviewUrl, setFramePreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (composerFrameFile) {
      const url = URL.createObjectURL(composerFrameFile);
      setFramePreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setFramePreviewUrl(null);
    }
  }, [composerFrameFile]);

  const chapterIdValid = chapterId.trim().length > 0;
  const chapterNumericId = Number.parseInt(chapterId, 10);
  const chapterIdForApi = Number.isFinite(chapterNumericId) ? chapterNumericId : NaN;

  /**
   * Normalise a raw URL coming from the API:
   * - Fix accidental double-slashes after the protocol, e.g. "https:\/\/api…" or "https://api…" with backslashes
   * - Trim whitespace
   */
  const normaliseVideoUrl = useCallback((raw: string | null | undefined): string => {
    if (!raw) return '';
    // Replace backslashes with forward slashes, then collapse any ://…// patterns
    return raw
      .trim()
      .replace(/\\\//g, '/')            // backslash → forward slash
      .replace(/([a-z])\/\/+/, '$1/');  // collapse duplicate slashes except after protocol
  }, []);

  const videoSrc = useMemo(() => normaliseVideoUrl(chapter?.attributes.video), [chapter?.attributes.video, normaliseVideoUrl]);

  useEffect(() => {
    if (videoChapterIdRef.current === chapter?.id && stableVideoSrc) return;
    videoChapterIdRef.current = chapter?.id;
    setStableVideoSrc(videoSrc);
  }, [chapter?.id, videoSrc, stableVideoSrc]);

  const pdfUrl = useMemo(() => (chapter ? firstPdfUrl(chapter) : null), [chapter]);
  // `video_ready` now covers both "real HLS is ready" and "the temporary
  // original-file fallback is playable" (see ChapterResource on the
  // backend) — a bare `video_status === 'processing'` check would otherwise
  // still block rendering even when a fallback stream is available.
  const videoIsProcessing = chapter?.attributes.video_ready === false;

  const partChapters = useMemo(() => {
    if (lectureChapters.length > 0) return lectureChapters;
    if (chapter) return [chapter];
    return [];
  }, [lectureChapters, chapter]);

  const currentPartIndex = useMemo(() => {
    const idx = partChapters.findIndex((c) => String(c.id) === String(chapterId));
    return idx >= 0 ? idx : 0;
  }, [partChapters, chapterId]);

  const prevChapter = useMemo(() => {
    if (currentPartIndex <= 0) return null;
    return partChapters[currentPartIndex - 1] ?? null;
  }, [partChapters, currentPartIndex]);

  const nextChapter = useMemo(() => {
    if (currentPartIndex < 0) return null;
    if (currentPartIndex >= partChapters.length - 1) return null;
    return partChapters[currentPartIndex + 1] ?? null;
  }, [partChapters, currentPartIndex]);

  const canOpenChapter = (candidate: Chapter | null): boolean =>
    candidate?.attributes.watch_access_state === 'available' &&
    candidate.attributes.video_ready !== false &&
    !isNoVideoUrl(candidate.attributes.video);
  const canPrevChapter = canOpenChapter(prevChapter);
  const canNextChapter = canOpenChapter(nextChapter);

  const goPrevChapter = useCallback(() => {
    if (!canOpenChapter(prevChapter) || !prevChapter?.id) return;
    router.push(`/${locale}/student/courses/watch/${prevChapter.id}`);
  }, [router, locale, prevChapter]);

  const goNextChapter = useCallback(() => {
    if (!canOpenChapter(nextChapter) || !nextChapter?.id) return;
    router.push(`/${locale}/student/courses/watch/${nextChapter.id}`);
  }, [router, locale, nextChapter]);

  const toggleTheater = useCallback(() => {
    setTheaterMode((v) => {
      const next = !v;
      try {
        window.localStorage.setItem('student.watch.theaterMode', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Hydrate theater preference once from localStorage (client-only)
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('student.watch.theaterMode');
      if (stored === '1') setTheaterMode(true);
    } catch {
      /* ignore */
    }
  }, []);

  const discussions = useMemo(() => buildDiscussionTree(normalizeDiscussions(chapter?.attributes.discussions)), [chapter]);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('discussion');
    if (id && /^\d+$/.test(id)) {
      setDiscussionsOpen(true);
      setSideTab('discussions');
      requestAnimationFrame(() => document.getElementById(`discussion-${id}`)?.scrollIntoView({ block: 'center' }));
    }
  }, [discussions]);


  const quizzes = useMemo(() => (chapter ? chapterQuizzes(chapter) : []), [chapter]);

  const examQuiz = useMemo(
    () => quizzes.find((q) => q.attributes?.type === 'exam') ?? null,
    [quizzes]
  );

  const examLockedByActivation = useMemo(() => {
    if (!examQuiz?.attributes) return false;
    return quizStudentMustActivateOrReactivate(examQuiz.attributes as unknown as Record<string, unknown>);
  }, [examQuiz]);

  const backHref = useMemo(() => {
    const courseId = chapter?.attributes?.course_id;
    if (courseId != null && String(courseId).trim() !== '') {
      return `/${locale}/student/courses/course-details/${courseId}`;
    }
    return `/${locale}/student/courses`;
  }, [chapter, locale]);

  const pdfPanelVisible = useMemo(
    () => (chapter ? isStudentChapterPdfVisible(chapter, courseLocked) : false),
    [chapter, courseLocked]
  );

  const viewsBadge = useMemo(() => {
    if (!chapter) return null;
    const maxViews = chapter.attributes.max_views;
    const current = chapter.attributes.current_user_views;
    if (maxViews != null && maxViews > 0) {
      return tDetails('viewsUsageBadge', { current, max: maxViews });
    }
    return null;
  }, [chapter, tDetails]);

  /** Course banner data (looks only). */
  const courseInfo = useMemo(() => {
    const a = (course?.attributes ?? {}) as {
      title?: string | null;
      thumbnail?: string | null;
      instructor?: { data?: { attributes?: { full_name?: string | null } } } | null;
      stats?: { lectures?: number | null } | null;
    };
    return {
      title: a.title?.trim() || '',
      thumb: a.thumbnail?.trim() || '',
      instructor: a.instructor?.data?.attributes?.full_name?.trim() || '',
      lectures: a.stats?.lectures ?? 0,
    };
  }, [course]);

  /** The compact course name in the sticky tabs row shows once the banner scrolls away. */
  const courseBannerRef = useRef<HTMLElement | null>(null);
  const [bannerOutOfView, setBannerOutOfView] = useState(false);
  useEffect(() => {
    const el = courseBannerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setBannerOutOfView(!e.isIntersecting), { rootMargin: '-120px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [chapter]);

  /** Large screens: the lessons / discussions card is as tall as the player and scrolls inside. */
  const [playerHeight, setPlayerHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = videoContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setPlayerHeight(mq.matches && !theaterMode ? Math.round(el.getBoundingClientRect().height) : null);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    mq.addEventListener('change', update);
    update();
    return () => {
      ro.disconnect();
      mq.removeEventListener('change', update);
    };
  }, [chapter, theaterMode]);

  const chapterThumb = useMemo(() => {
    const u = chapter?.attributes?.thumbnail?.trim();
    return u || '/Logo.jpeg';
  }, [chapter]);

  const accessDenied = watchAccessDenied || clientPlaybackBlocked;
  // The views are used up: the closed player offers activating the lesson again with a code.
  const [viewsLockedByMeter, setViewsLockedByMeter] = useState(false);
  const [viewsActivationOpen, setViewsActivationOpen] = useState(false);
  const viewsUsedUp = accessDenied && (viewsLockedByMeter || chapter?.attributes.watch_access_state === 'view_limit_reached');

  useEffect(() => {
    setClientPlaybackBlocked(false);
    setPlaybackBlockMessage(null);
    setViewsLockedByMeter(false);
    setViewsActivationOpen(false);
  }, [chapterId]);

  // Leaving a chapter invalidates the composer snapshot (the moment + frame
  // belong to the previous video) — fully reset it and cancel any pending capture.
  useEffect(() => {
    captureSessionRef.current += 1;
    setComposerOpen(false);
    setComposerText('');
    setComposerMoment(null);
    setComposerFrameFile(null);
    setFrameDismissed(false);
    setIsCapturingMoment(false);
  }, [chapterId]);

  const watchMeter = useChapterViewRecording({
    chapterId: chapterIdForApi,
    videoRef: hlsVideoRef,
    videoSrc: stableVideoSrc,
    viewByMinute: chapter?.attributes?.view_by_minute ?? 0,
    enabled: Number.isFinite(chapterIdForApi) && !accessDenied && !videoIsProcessing && Boolean(stableVideoSrc),
    onViewRecordError: (msg) => {
      toast.error(msg, { id: 'view-record-error' });
    },
    onLocked: (reason, message) => {
      setClientPlaybackBlocked(true);
      setViewsLockedByMeter(reason === 'views');
      setPlaybackBlockMessage(reason === 'views' ? null : message ?? null);
    },
  });

  // Keep PDF closed by default; reset when chapter changes
  useEffect(() => {
    setShowPdf(false);
  }, [chapterId]);

  useEffect(() => {
    if (!pdfPanelVisible) setShowPdf(false);
  }, [pdfPanelVisible]);

  // Track current video moment from native <video> element timeupdate
  useEffect(() => {
    const video = hlsVideoRef.current;
    if (!video) return;
    const onTimeUpdate = () => {
      if (Number.isFinite(video.currentTime)) {
        setCurrentVideoMoment(video.currentTime);
      }
    };
    video.addEventListener('timeupdate', onTimeUpdate);
    return () => video.removeEventListener('timeupdate', onTimeUpdate);
    // `accessDenied` is a dep because the player unmounts/remounts when it
    // toggles, and the listener must re-attach to the new <video> element.
  }, [stableVideoSrc, accessDenied]);

  useEffect(() => {
    if (!Number.isFinite(chapterIdForApi) || watchAccessDenied) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.chapters.get(chapterIdForApi, { skipAuthRedirect: true });
        if (cancelled) return;
        if (res.data.attributes.watch_access_state !== 'available') {
          setClientPlaybackBlocked(true);
          setPlaybackBlockMessage(null);
        } else {
          setClientPlaybackBlocked(false);
          setPlaybackBlockMessage(null);
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof ApiError ? err.message : "You can't watch this chapter.";
        setClientPlaybackBlocked(true);
        setPlaybackBlockMessage(msg);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chapterIdForApi, watchAccessDenied]);

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as any;
      const fsEl =
        document.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement;
      setIsFullscreen(!!fsEl);
      setIsPdfFullscreen(fsEl === pdfPanelRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    document.addEventListener('mozfullscreenchange', onFsChange);
    document.addEventListener('MSFullscreenChange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      document.removeEventListener('mozfullscreenchange', onFsChange);
      document.removeEventListener('MSFullscreenChange', onFsChange);
    };
  }, []);

  const togglePdfFullscreen = () => {
    const el = pdfPanelRef.current as any;
    if (!el) return;
    const doc = document as any;
    const isFs =
      document.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.mozFullScreenElement ||
      doc.msFullscreenElement;
    if (isFs) {
      if (typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => { });
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        try {
          doc.webkitExitFullscreen();
        } catch {
          /* ignore */
        }
      }
    } else {
      const req =
        el?.requestFullscreen?.bind(el) ??
        el?.webkitRequestFullscreen?.bind(el) ??
        el?.mozRequestFullScreen?.bind(el) ??
        el?.msRequestFullscreen?.bind(el);
      if (req) {
        try {
          const p = req();
          if (p != null && typeof (p as Promise<void>).catch === 'function') {
            void (p as Promise<void>).catch(() => { });
          }
        } catch {
          /* ignore */
        }
      }
    }
  };

  useEffect(() => {
    if (!composerOpen) return;
    const id = window.requestAnimationFrame(() => {
      composerTextareaRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [composerOpen]);

  const refreshChapter = async () => {
    // Fetch ONLY the updated discussions list via API call instead of router.refresh()
    // router.refresh() re-fetches the entire chapter from server, returning a new video URL (fresh OTP/token),
    // causing the iframe to fully reload/restart mid-playback. This decouples discussion updates from video state.
    try {
      if (!Number.isFinite(chapterIdForApi)) return;
      const res = await api.chapters.get(chapterIdForApi, { skipAuthRedirect: true });
      // Update local discussions state without touching video URL
      // The chapter object from API will have updated discussions, but we ignore video URL changes
      // since stableVideoSrc is stored separately and only updates on chapter.id change
      // Note: This requires the parent component to handle the chapter prop update gracefully
      // For now, we still call router.refresh() but the video won't reload due to stableVideoSrc
      router.refresh();
    } catch (err) {
      console.error('[ChapterWatchView] Failed to refresh discussions:', err);
    }
  };

  // Helper to get current video moment for discussions.
  // Read the live element first — the `timeupdate` state can lag or stop
  // updating if the player remounts — and fall back to the tracked state.
  const getCurrentVideoMoment = useCallback((): number => {
    const video = hlsVideoRef.current;
    if (video && Number.isFinite(video.currentTime) && video.currentTime >= 0) {
      return video.currentTime;
    }
    return Number.isFinite(currentVideoMoment) && currentVideoMoment >= 0
      ? currentVideoMoment
      : 0;
  }, [currentVideoMoment]);

  const startRecording = useCallback(async () => {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error(locale === 'ar' ? 'التسجيل الصوتي غير مدعوم على هذا المتصفح' : 'Voice recording is not supported in this browser');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      // iOS Safari's MediaRecorder produces audio/mp4, not webm — pick the
      // first container the browser actually supports so the stored blob's
      // mime matches its real contents.
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const mr = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        const mime = mr.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      toast.error(locale === 'ar' ? 'تم رفض الوصول إلى الميكروفون' : 'Microphone access denied');
    }
  }, [locale]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }, []);

  const clearRecording = useCallback(() => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(null);
    setAudioUrl(null);
    setRecordingSeconds(0);
    setIsRecording(false);
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }, [audioUrl]);

  const formatRecordingTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  /**
   * Toggle the composer open/closed. When opening, run the 3-level
   * screenshot capture pipeline asynchronously.
   *
   * The video `moment` is snapshotted synchronously at click time so it
   * always reflects the exact playback position the user wanted to ask about.
   */
  const handleAskMomentClick = useCallback(() => {
    // If already open, close it and cancel any in-flight capture
    if (composerOpen) {
      captureSessionRef.current += 1;
      setComposerMoment(null);
      setComposerFrameFile(null);
      setFrameDismissed(false);
      setIsCapturingMoment(false);
      setComposerOpen(false);
      return;
    }

    // Snapshot the exact moment synchronously at click time — every capture
    // retry inside the pipeline represents this moment, never a drifted one.
    const moment = getCurrentVideoMoment();
    setComposerMoment(moment);
    setFrameDismissed(false);
    setComposerFrameFile(null);
    setComposerOpen(true);

    const session = ++captureSessionRef.current;
    const video = hlsVideoRef.current;

    // Without a mounted <video> (PDF-only chapter / placeholder) a snapshot is
    // meaningless — post the discussion without an image, no user interaction.
    if (!video) {
      setIsCapturingMoment(false);
      return;
    }

    setIsCapturingMoment(true);

    // Fully automatic pipeline: real frame → bounded retries → component
    // capture → synthetic snapshot. It never requires user input.
    captureDiscussionScreenshot({
      video,
      container: videoContainerRef.current,
      timestamp: moment,
      courseTitle: lectureTitle.trim() || undefined,
      chapterTitle: chapter?.attributes?.title?.trim() || undefined,
      thumbnailUrl: chapter?.attributes?.thumbnail?.trim() || null,
      locale,
    })
      .then((result) => {
        // Stale run — the composer was closed/reopened or the chapter changed.
        if (captureSessionRef.current !== session) return;
        setIsCapturingMoment(false);
        // The user may have removed the frame while capture was running.
        if (frameDismissedRef.current || composerFrameFileRef.current) return;
        if (result.success && result.file) {
          setComposerFrameFile(result.file);
        }
        // On total failure the discussion simply posts without a screenshot.
      })
      .catch((err) => {
        if (process.env.NODE_ENV === 'development') {
          console.error('[DiscussionCapture] pipeline error:', err);
        }
        if (captureSessionRef.current !== session) return;
        setIsCapturingMoment(false);
      });
  }, [composerOpen, getCurrentVideoMoment, locale, lectureTitle, chapter]);

  const submitComposer = async () => {
    if (!Number.isFinite(chapterIdForApi)) return;
    setComposerSubmitting(true);
    try {
      // Use the moment + frame snapshotted when the user clicked
      // "Ask about this moment" so the comment is anchored to that exact
      // moment of the video.
      const moment = composerMoment ?? getCurrentVideoMoment();
      const frameFile = frameDismissed ? null : composerFrameFile;

      if (composerMode === 'voice') {
        if (!audioBlob) {
          toast.error(tx("Please record a voice note first"));
          return;
        }
        const formData = new FormData();
        formData.append('chapter_id', String(chapterIdForApi));
        formData.append('type', 'voice');
        formData.append('discussion_type', 'voice');
        formData.append('moment', String(moment));
        formData.append('parent_id', '');
        formData.append('duration', String(recordingSeconds));
        // Extension must match the real recorded container: iOS Safari
        // records audio/mp4, everything else webm/opus.
        const voiceMime = audioBlob.type || 'audio/webm';
        const voiceExt = /mp4|aac|m4a/i.test(voiceMime) ? 'm4a' : /ogg/i.test(voiceMime) ? 'ogg' : 'webm';
        const voiceFile = new File([audioBlob], `voice-note.${voiceExt}`, { type: voiceMime });
        // Backend contract: the discussion endpoint does not expose a
        // separate `voice` key — the audio travels in the `content` field,
        // mirroring how text discussions use it.
        formData.append('content', voiceFile, voiceFile.name);
        if (frameFile) {
          // Keep the original name/extension for manually attached images
          // (iOS Photos may hand us PNG/HEIC) so it matches the mime type.
          formData.append('image', frameFile, frameFile.name || 'screenshot.jpg');
        }
        await api.discussions.create(formData);
        toast.success(t('discussionPosted'));
        clearRecording();
        setComposerMode('text');
      } else {
        const text = composerText.trim();
        if (!text) {
          toast.error(t('discussionContentRequired'));
          return;
        }
        const formData = new FormData();
        formData.append('chapter_id', String(chapterIdForApi));
        formData.append('type', 'text');
        formData.append('discussion_type', 'text');
        formData.append('content', text);
        formData.append('moment', String(moment));
        formData.append('parent_id', '');
        if (frameFile) {
          formData.append('image', frameFile, frameFile.name || 'screenshot.jpg');
        }
        await api.discussions.create(formData);
        toast.success(t('discussionPosted'));
        setComposerText('');
      }
      // Clear the snapshot — the next "Ask about this moment" will take
      // a fresh one.
      setComposerMoment(null);
      setComposerFrameFile(null);
      setFrameDismissed(false);
      await refreshChapter();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t('discussionPostError');
      toast.error(msg);
    } finally {
      setComposerSubmitting(false);
    }
  };

  const submitReply = async (parentId: string | number, momentSource?: number | null) => {
    const text = replyText.trim();
    if (!text) {
      toast.error(t('discussionContentRequired'));
      return;
    }
    if (!Number.isFinite(chapterIdForApi)) return;

    setReplySubmitting(true);
    try {
      await api.discussions.create({
        chapter_id: chapterIdForApi,
        type: 'text',
        content: text,
        moment: momentSource ?? getCurrentVideoMoment(),
        parent_id: Number(parentId),
        discussion_type: 'text',
      });
      toast.success(t('discussionPosted'));
      setReplyText('');
      setReplyToId(null);
      await refreshChapter();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t('discussionPostError');
      toast.error(msg);
    } finally {
      setReplySubmitting(false);
    }
  };

  if (!chapterIdValid) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8" dir={dir}>
        <p className="text-sm text-red-400">{tDetails('invalidId')}</p>
        <Link href={`/${locale}/student/courses`} className="mt-4 inline-flex text-sm font-medium text-[#2563EB] transition-colors hover:text-[#1d4ed8]">
          {tDetails('watchBack')}
        </Link>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8" dir={dir}>
        <Link
          href={backHref}
          className="group mb-6 inline-flex items-center gap-2 text-sm font-medium text-slate-700 transition-colors hover:text-slate-950"
        >
          <ArrowLeft className="size-4 text-slate-600 transition-colors group-hover:text-slate-950 rtl:rotate-180" />
          {tDetails('watchBack')}
        </Link>
        <div className="rounded-2xl border border-red-900/60 bg-red-950/40 px-6 py-8 text-sm text-red-200">
          {tDetails('error')}: {loadError}
        </div>
      </div>
    );
  }

  if (!chapter) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8" dir={dir}>
        <Link
          href={backHref}
          className="group mb-6 inline-flex items-center gap-2 text-sm font-medium text-slate-700 transition-colors hover:text-slate-950"
        >
          <ArrowLeft className="size-4 text-slate-600 transition-colors group-hover:text-slate-950 rtl:rotate-180" />
          {tDetails('watchBack')}
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-8 py-12 text-center text-sm text-slate-600">
          {tDetails('watchNotFound')}
        </div>
      </div>
    );
  }

  const attrs = chapter.attributes;
  const startExamHref =
    examQuiz != null
      ? buildStudentStartExamHref(locale, String(examQuiz.id), attrs.course_id ?? null)
      : null;

  const pdfToggleVisible = pdfUrl && pdfPanelVisible;

  const pdfWatchPanel =
    showPdf && pdfUrl && pdfPanelVisible ? (
      <div ref={pdfPanelRef} className={`flex min-h-0 flex-col bg-white ${isPdfFullscreen ? 'fixed inset-0 z-[9999] h-screen w-screen' : ''}`}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-[#f8fafc] px-3 py-2.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="size-4 shrink-0 text-[#2D43D1]" aria-hidden />
            <span className="truncate text-sm font-semibold text-slate-900">{t('lectureMaterial')}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-md border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setPdfScale((s) => Math.max(0.5, s - 0.1))}
                className="flex size-7 items-center justify-center rounded text-[#64748B] hover:bg-slate-100"
                title={tx("Zoom Out")}
              >
                <ZoomOut className="size-3.5" />
              </button>
              <span className="min-w-[2.5rem] text-center text-[10px] font-bold text-slate-600 sm:text-xs">
                {Math.round(pdfScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setPdfScale((s) => Math.min(2.5, s + 0.1))}
                className="flex size-7 items-center justify-center rounded text-[#64748B] hover:bg-slate-100"
                title={tx("Zoom In")}
              >
                <ZoomIn className="size-3.5" />
              </button>
              <div className="mx-0.5 h-3 w-px bg-slate-200" />
              <button
                type="button"
                onClick={() => setPdfScale(1.0)}
                className="flex size-7 items-center justify-center rounded text-[#64748B] hover:bg-slate-100"
                title={tx("Reset Zoom")}
              >
                <RotateCcw className="size-3.5" />
              </button>
            </div>

            {!isMobile && (
              <button
                type="button"
                onClick={togglePdfFullscreen}
                className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white p-1.5 text-[#64748B] transition hover:bg-slate-50"
                title={isPdfFullscreen ? 'Exit fullscreen' : 'Full screen'}
              >
                {isPdfFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPdf(false)}
              className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 sm:text-xs"
            >
              {t('hidePdf')}
            </button>
          </div>
        </div>
        <div className={`watch-pdf-scroll min-h-0 flex-1 overflow-y-auto overflow-x-auto overscroll-y-contain bg-[#eef2f6] px-2 py-3 touch-pan-x touch-pan-y sm:px-3 [-webkit-overflow-scrolling:touch] [overflow-anchor:none] ${isPdfFullscreen ? 'h-[calc(100vh-44px)]' : ''}`}>
          <PdfPreviewModal
            variant="inline"
            expandToContainer
            title={t('lectureMaterial')}
            open={showPdf}
            pdfUrl={pdfUrl}
            scale={pdfScale}
            onScaleChange={setPdfScale}
            contentType="chapters"
          />
        </div>
        <p className="hidden shrink-0 border-t border-slate-200 bg-[#f8fafc] px-4 py-2 text-center text-[11px] text-slate-500 sm:block">
          {t('pdfSyncHint')}
        </p>
      </div>
    ) : null;


  return (
    <>
      <div
        className="watch-light min-h-screen overflow-x-clip pb-28 text-[#0A1033] [-webkit-tap-highlight-color:transparent] sm:pb-[max(2.5rem,env(safe-area-inset-bottom,0px))]"
        dir={dir}
      >
        {/* Course banner: course, instructor and the lesson's chips on one line (looks only) */}
        <div className={`mx-auto w-full px-4 pt-3 sm:px-6 sm:pt-6 lg:px-8 ${theaterMode ? 'max-w-[112rem]' : 'max-w-[90rem]'}`}>
          <section
            ref={courseBannerRef}
            className="watch-dark relative isolate overflow-hidden rounded-[22px] bg-[#0A1033] text-white shadow-[0_24px_50px_-30px_rgba(45,70,232,0.75)]"
          >
            {courseInfo.thumb ? (
              <Image src={courseInfo.thumb} alt="" fill priority className="-z-20 object-cover object-center opacity-40" sizes="(max-width: 768px) 100vw, 1400px" />
            ) : null}
            <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_120%_at_100%_0%,rgba(53,80,240,0.75)_0%,transparent_60%),linear-gradient(180deg,rgba(10,16,51,0.55)_0%,rgba(10,16,51,0.92)_100%)]" aria-hidden />

            <div className="flex items-center gap-4 p-4 sm:gap-5 sm:p-6">
              {courseInfo.thumb ? (
                <div className="relative hidden size-24 shrink-0 overflow-hidden rounded-2xl bg-white ring-4 ring-white/15 sm:block lg:size-28">
                  <Image src={courseInfo.thumb} alt="" fill className="object-cover" sizes="112px" />
                </div>
              ) : null}

              <div className="min-w-0 flex-1">
                <Link
                  href={backHref}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white/90 ring-1 ring-white/15 transition hover:bg-white/20"
                >
                  <ArrowLeft className="size-3.5 shrink-0 rtl:rotate-180" aria-hidden />
                  {tDetails('watchBack')}
                </Link>
                <h1 className="mt-3 text-xl font-extrabold leading-tight tracking-tight sm:text-2xl lg:text-[1.85rem]">
                  {courseInfo.title || attrs.title}
                </h1>
                {courseInfo.instructor ? (
                  <p className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-white/80">
                    <UserRound className="size-4 shrink-0" aria-hidden />
                    {courseInfo.instructor}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {lectureTitle ? (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white ring-1 ring-white/15 sm:text-[13px]">
                      <Layers className="size-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{lectureTitle}</span>
                    </span>
                  ) : null}
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white ring-1 ring-white/15 sm:text-[13px]">
                    <Play className="size-3.5 shrink-0" fill="currentColor" aria-hidden />
                    <span className="truncate">{attrs.title}</span>
                    {partChapters.length > 1 ? (
                      <span className="shrink-0 text-white/65" dir="ltr">{currentPartIndex + 1}/{partChapters.length}</span>
                    ) : null}
                  </span>
                  {courseInfo.lectures > 0 ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white ring-1 ring-white/15 sm:text-[13px]">
                      <FileText className="size-3.5 shrink-0" aria-hidden />
                      {tDetails('heroLectureCount', { count: courseInfo.lectures })}
                    </span>
                  ) : null}
                  {viewsBadge ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8766A]/25 px-3 py-1.5 text-xs font-bold text-[#FFD9D3] ring-1 ring-[#E8766A]/40 sm:text-[13px]">
                      <Eye className="size-3.5 shrink-0" aria-hidden />
                      {viewsBadge}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Course tabs (open the course page on that tab); pinned under the header with the course name once the banner scrolls away */}
        {chapter.attributes.course_id != null && String(chapter.attributes.course_id).trim() !== '' ? (
          <div className={`sticky top-14 z-30 mx-auto mb-4 mt-4 w-full px-4 sm:top-16 sm:mb-6 sm:px-6 lg:px-8 ${theaterMode ? 'max-w-[112rem]' : 'max-w-[90rem]'}`}>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E6EAF6] bg-white/90 px-2 shadow-[0_10px_24px_-22px_rgba(10,16,51,0.45)] backdrop-blur-xl">
              <nav className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <div className="flex min-w-max items-center gap-1">
                  {([
                    { key: 'lectures', icon: Layers },
                    { key: 'exams', icon: ClipboardList },
                    { key: 'community', icon: Users },
                    { key: 'liveSession', icon: Video },
                    { key: 'notes', icon: NotebookPen },
                    { key: 'library', icon: Library },
                  ] as const).map(({ key, icon: Icon }) => (
                    <Link
                      key={key}
                      href={`${backHref}?tab=${key}`}
                      aria-current={key === 'lectures' ? 'page' : undefined}
                      className={`inline-flex items-center gap-2 whitespace-nowrap border-b-[3px] px-3 py-3.5 text-sm font-bold transition sm:px-4 ${key === 'lectures' ? 'border-[#E8766A] text-[#0A1033]' : 'border-transparent text-[#64748B] hover:text-[#2D46E8]'}`}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      {tDetails(`tabs.${key}`)}
                    </Link>
                  ))}
                </div>
              </nav>
              <div
                className={`hidden shrink-0 items-center gap-2.5 border-s border-[#E6EAF6] py-2 ps-3 pe-1 transition-opacity duration-300 lg:flex ${bannerOutOfView ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                aria-hidden={!bannerOutOfView}
              >
                <span className="min-w-0 text-end">
                  <span className="block max-w-[16rem] truncate text-sm font-extrabold text-[#0A1033]">{courseInfo.title || attrs.title}</span>
                  {courseInfo.instructor ? <span className="block max-w-[16rem] truncate text-xs text-[#64748B]">{courseInfo.instructor}</span> : null}
                </span>
                {courseInfo.thumb ? (
                  <span className="relative size-9 shrink-0 overflow-hidden rounded-lg bg-[#F4F6FD] ring-1 ring-[#E6EAF6]">
                    <Image src={courseInfo.thumb} alt="" fill className="object-cover" sizes="36px" />
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="h-4 sm:h-6" aria-hidden />
        )}

        {/* Two columns on large screens: the player (start side, right in Arabic) and the lessons + discussions */}
        <div className={`mx-auto w-full max-w-full overflow-x-clip px-0 sm:px-6 lg:px-8 [-webkit-overflow-scrolling:touch] ${theaterMode ? 'max-w-[112rem]' : 'max-w-[90rem] lg:grid lg:grid-cols-[minmax(0,1.75fr)_minmax(300px,1fr)] lg:items-start lg:gap-6'}`}>
          <div className="min-w-0">
            <div>
              <div className="flex flex-col">
                <div ref={videoContainerRef} className="watch-dark overflow-hidden bg-black shadow-[0_18px_40px_-24px_rgba(10,16,51,0.6)] sm:rounded-2xl">
                  {viewsUsedUp ? (
                    <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-slate-950 px-6 text-center">
                      <span className="flex size-14 items-center justify-center rounded-full bg-white/10 text-white">
                        <ViewsLockIcon className="size-6" aria-hidden />
                      </span>
                      <p className="max-w-md text-base font-bold text-white sm:text-lg">{t('viewsUsedUp')}</p>
                      <p className="max-w-md text-sm leading-6 text-slate-300">{t('viewsUsedUpHint')}</p>
                      <div className="mt-2 flex flex-col items-stretch gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => setViewsActivationOpen(true)}
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2137D6] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1C2EB8]"
                        >
                          <ViewsKeyIcon className="size-4" aria-hidden />
                          {t('viewsUsedUpActivate')}
                        </button>
                        <Link
                          href={backHref}
                          className="inline-flex items-center justify-center rounded-xl border border-slate-600 bg-slate-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
                        >
                          {tDetails('watchBack')}
                        </Link>
                      </div>
                      <StudentCourseActivationModal
                        open={viewsActivationOpen}
                        onClose={() => setViewsActivationOpen(false)}
                        courseId={String(chapterIdForApi)}
                        courseTitle={chapter?.attributes.title ?? ''}
                        activationItemType="chapter"
                        onActivated={() => { window.location.reload(); }}
                      />
                    </div>
                  ) : accessDenied ? (
                    // Checked before videoIsProcessing/stableVideoSrc: a locked
                    // chapter's API response typically omits the video URL
                    // entirely, so without this ordering the messages below
                    // (which imply the video will become available) would
                    // show instead of the truth — access isn't granted yet.
                    <div className="flex aspect-video flex-col items-center justify-center gap-4 bg-slate-950 px-6 text-center">
                      <p className="max-w-md text-sm font-medium text-slate-200">
                        {playbackBlockMessage ??
                          (chapter?.attributes.watch_access_state === 'video_not_ready' ||
                          chapter?.attributes.watch_access_state === 'not_published'
                            ? tDetails('chapterNotAvailable')
                            : t('watchAccessDenied'))}
                      </p>
                      {chapter?.attributes.watch_access_state !== 'video_not_ready' &&
                      chapter?.attributes.watch_access_state !== 'not_published' ? (
                        <p className="max-w-md text-xs text-slate-500">{t('watchAccessDeniedHint')}</p>
                      ) : null}
                      <Link
                        href={backHref}
                        className="rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700"
                      >
                        {tDetails('watchBack')}
                      </Link>
                    </div>
                  ) : videoIsProcessing ? (
                    <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-slate-950 px-6 text-center">
                      <p className="text-sm font-medium text-slate-300">{t('videoProcessing')}</p>
                    </div>
                  ) : stableVideoSrc ? (
                      <HlsVideoPlayer
                        key={stableVideoSrc}
                        ref={hlsVideoRef}
                        containerRef={videoContainerRef}
                        src={stableVideoSrc}
                        showCustomControls
                        showWatermark
                        watermarkContentType="chapters"
                        initialWatermarkResolution={initialWatermarkResolution ?? null}
                        showStaticStudentOverlay
                        staticOverlaySubtitle={lectureTitle.trim() || attrs.title?.trim()}
                        viewOverlay={<ViewMeterOverlay meter={watchMeter} videoRef={hlsVideoRef} />}
                        watchOverlay={
                          pdfToggleVisible ? (
                            <button
                              type="button"
                              onClick={() => setShowPdf((v) => !v)}
                              className={`inline-flex shrink-0 items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl border px-3 py-1.5 sm:px-4 sm:py-2.5 text-xs sm:text-sm font-semibold text-white transition active:scale-[0.99] ${showPdf
                                ? 'border-slate-500/90 bg-slate-800 hover:bg-slate-700'
                                : 'border-slate-600/90 bg-slate-800/90 hover:bg-slate-800'
                                }`}
                            >
                              <FileText className="size-3.5 sm:size-4 shrink-0" aria-hidden />
                              <span className="max-w-[5.5rem] truncate sm:max-w-none">
                                {showPdf ? t('hidePdf') : t('showPdf')}
                              </span>
                            </button>
                          ) : undefined
                        }
                        watchPanel={showPdf && pdfUrl && pdfPanelVisible ? pdfWatchPanel : undefined}
                        switchingPlaybackLabel={t('switchingPlaybackMethod')}
                        onPrevChapter={canPrevChapter ? goPrevChapter : undefined}
                        onNextChapter={canNextChapter ? goNextChapter : undefined}
                        canPrevChapter={canPrevChapter}
                        canNextChapter={canNextChapter}
                        chapterInfoTitle={attrs.title?.trim() || undefined}
                        theaterMode={theaterMode}
                        onToggleTheater={toggleTheater}
                        onFatalPlaybackError={({ reason }) => {
                          const isIOS = isIOSDevice();
                          console.warn('[ChapterWatchView] Fatal playback error encountered', {
                            reason,
                            isIOS,
                            currentSrc: stableVideoSrc,
                          });

                          console.error('[ChapterWatchView] Fatal playback error:', reason);
                          toast.error(t('hlsPlaybackError'));
                        }}
                      />
                  ) : (
                    // NO VIDEO CASE
                    pdfUrl && pdfPanelVisible ? (
                      <div className="bg-slate-950">
                        <div className="mx-auto max-w-5xl">
                          <div className="aspect-[16/10] w-full sm:aspect-[16/9]">
                            {pdfWatchPanel}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-slate-950 px-6 text-center">
                        <div className="flex size-16 items-center justify-center rounded-full bg-[#2D43D1]/90 text-white">
                          <Play className="size-8 translate-x-0.5" fill="currentColor" />
                        </div>
                        <p className="text-sm font-medium text-slate-300">{attrs.title}</p>
                        <p className="text-xs text-slate-500">{tDetails('watchNoVideo')}</p>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* Under video: stacked on small screens; desktop = one row like design (Ask | Lecture parts inline | Discussions). */}
              <div className="mt-4 rounded-2xl border border-[#E6EAF6] bg-white px-0 py-0 shadow-[0_1px_2px_rgba(10,16,51,0.04),0_12px_30px_-22px_rgba(45,70,232,0.35)] sm:px-6 sm:py-3.5">
                <div className="flex flex-col gap-3 px-4 pb-6 pt-5 sm:px-5 sm:pb-7 sm:pt-7 md:grid md:grid-cols-1 lg:grid-cols-[auto_minmax(0,1fr)] md:items-center md:gap-5 md:px-5 md:py-3.5 md:pb-3.5 md:pt-3.5 lg:gap-6 lg:px-6">
                  <div className="flex justify-stretch max-md:border-b max-md:border-slate-800/90 md:min-w-0 md:justify-start">
                    {Number.isFinite(chapterIdForApi) ? (
                      <button
                        type="button"
                        onClick={handleAskMomentClick}
                        className={`inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-8 py-3 text-sm font-semibold text-white shadow-sm transition active:scale-[0.99] max-md:rounded-none max-md:px-12 sm:min-h-0 sm:w-auto sm:px-7 sm:py-2.5 md:shrink-0 ${composerOpen
                          ? 'bg-[#2436b0] sm:ring-2 sm:ring-white/20'
                          : 'bg-[#2D43D1] hover:bg-[#2436b0]'
                          }`}
                      >
                        <MessageCircle className="size-4 shrink-0 stroke-[2]" aria-hidden />
                        {t('askMoment')}
                      </button>
                    ) : (
                      <span className="h-10" aria-hidden />
                    )}
                  </div>

                  {/* <div className="min-w-0 md:flex md:justify-center md:px-1">
                  <div className="flex flex-col items-center gap-2 md:flex-row md:items-center md:justify-center md:gap-2.5 md:overflow-x-auto md:py-0.5">
                    <span className="w-full text-center text-xs font-medium text-slate-400 sm:text-sm md:w-auto md:shrink-0 md:text-start">
                      {t('lecturePartsToolbar')}
                    </span>
                    <div className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 [-ms-overflow-style:none] [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:pb-0 md:justify-center md:pb-0 [&::-webkit-scrollbar]:hidden">
                      {partChapters.map((ch, idx) => {
                        const active = String(ch.id) === String(chapterId);
                        const href = `/${locale}/student/courses/watch/${ch.id}`;
                        const partPlayable = isStudentChapterVideoPlayable(ch);
                        if (partPlayable) {
                          return (
                            <Link
                              key={ch.id}
                              href={href}
                              prefetch
                              className={`snap-start whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition md:rounded-lg md:px-4 md:py-2 md:text-sm ${active
                                ? 'bg-[#2D43D1] text-white'
                                : 'border border-slate-600/90 bg-slate-800/90 text-slate-200 hover:border-slate-500 hover:bg-slate-800'
                                }`}
                            >
                              {t('partLabel', { number: idx + 1 })}
                            </Link>
                          );
                        }
                        return (
                          <span
                            key={ch.id}
                            title={t('partLockedTooltip')}
                            className={`inline-flex snap-start cursor-not-allowed items-center gap-1 whitespace-nowrap rounded-lg border px-3.5 py-2 text-xs font-semibold opacity-80 md:rounded-lg md:px-4 md:py-2 md:text-sm ${active
                              ? 'border-amber-500/60 bg-slate-900/90 text-amber-100'
                              : 'border-slate-600/80 bg-slate-800/80 text-slate-400'
                              }`}
                            aria-disabled
                          >
                            <Lock className="size-3.5 shrink-0 opacity-90" aria-hidden />
                            {t('partLabel', { number: idx + 1 })}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div> */}

                  <div className="flex items-center justify-stretch gap-2 md:min-w-0 md:justify-end">
                    {pdfToggleVisible ? (
                      <button
                        type="button"
                        onClick={() => setShowPdf((v) => !v)}
                        className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold text-white transition active:scale-[0.99] md:hidden ${showPdf
                          ? 'border-[#2D43D1]/70 bg-[#2D43D1]/20 hover:bg-[#2D43D1]/30 text-white'
                          : 'border-slate-600/90 bg-slate-800/90 hover:bg-slate-800 text-slate-200'
                          }`}
                      >
                        <FileText className="size-4 shrink-0" aria-hidden />
                        <span>{showPdf ? t('hidePdf') : t('showPdf')}</span>
                      </button>
                    ) : null}
                    {/* The discussions live in the side card's «النقاشات» tab only (the button that was here is removed). */}
                  </div>
                </div>
              </div>

              {Number.isFinite(chapterIdForApi) && composerOpen ? (
                <div className="border-t border-slate-800/80 bg-[#050915] px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-4 sm:px-6 sm:pb-5">
                  {/* Mode tabs */}
                  <div className="mb-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => { setComposerMode('text'); clearRecording(); }}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${composerMode === 'text' ? 'bg-[#2D43D1] text-white' : 'border border-slate-700 text-slate-400 hover:border-slate-500 hover:text-white'}`}
                    >
                      <MessageCircle className="size-3.5" />
                      {tx("Text")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode('voice')}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${composerMode === 'voice' ? 'bg-[#2D43D1] text-white' : 'border border-slate-700 text-slate-400 hover:border-slate-500 hover:text-white'}`}
                    >
                      <Mic className="size-3.5" />
                      {tx("Voice")}
                    </button>
                  </div>

                  {composerMode === 'text' ? (
                    <div className="flex gap-3">
                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-slate-700 bg-slate-800 sm:h-14 sm:w-14">
                        <Image src={chapterThumb} alt="" fill className="object-cover" sizes="56px" />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <textarea
                          ref={composerTextareaRef}
                          rows={3}
                          value={composerText}
                          onChange={(e) => setComposerText(e.target.value)}
                          disabled={composerSubmitting}
                          placeholder={t('composerPlaceholder')}
                          className="w-full resize-none rounded-lg border border-slate-700 bg-slate-950/90 px-4 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-[#2D43D1] focus:outline-none focus:ring-1 focus:ring-[#2D43D1] disabled:opacity-60 sm:text-sm"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                            <span className="flex items-center gap-1 text-[11px] text-slate-500">
                              <Camera className="size-3" />
                              {composerMoment != null
                                ? t('composerMomentLabel', {
                                  time: formatMomentSeconds(composerMoment) ?? '—',
                                })
                                : t('screenshotCaptured')}
                            </span>
                            {isCapturingMoment && !framePreviewUrl ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                <Loader2 className="size-3 animate-spin" />
                                {locale === 'ar' ? 'جاري الالتقاط…' : 'Capturing…'}
                              </span>
                            ) : framePreviewUrl ? (
                              <div className="relative flex items-center">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={framePreviewUrl}
                                  alt="Screenshot preview"
                                  className="h-[44px] w-auto rounded border border-slate-700 shadow-sm opacity-90 object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setComposerFrameFile(null);
                                    setFrameDismissed(true);
                                  }}
                                  className="ms-1.5 inline-flex size-5 items-center justify-center rounded-full bg-slate-800 text-slate-400 hover:bg-red-600 hover:text-white text-xs transition"
                                  title={locale === 'ar' ? 'إزالة الصورة' : 'Remove image'}
                                >
                                  &times;
                                </button>
                              </div>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => void submitComposer()}
                            disabled={composerSubmitting || !composerText.trim()}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2D43D1] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2436b0] active:scale-[0.99] disabled:opacity-50 sm:min-h-0 sm:px-4 sm:py-2"
                          >
                            {composerSubmitting ? (
                              <Loader2 className="size-4 animate-spin" aria-hidden />
                            ) : (
                              <Send className="size-4 rtl:rotate-180" aria-hidden />
                            )}
                            {t('composerPost')}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
                      {!audioBlob ? (
                        <div className="flex flex-col items-center gap-4 py-4">
                          {composerMoment != null ? (
                            <div className="flex flex-wrap items-center gap-2 self-start">
                              <span className="flex items-center gap-1 text-[11px] text-slate-500">
                                <Camera className="size-3" />
                                {t('composerMomentLabel', {
                                  time: formatMomentSeconds(composerMoment) ?? '—',
                                })}
                              </span>
                              {isCapturingMoment && !framePreviewUrl ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                  <Loader2 className="size-3 animate-spin" />
                                  {locale === 'ar' ? 'جاري الالتقاط…' : 'Capturing…'}
                                </span>
                              ) : framePreviewUrl ? (
                                <div className="relative flex items-center">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={framePreviewUrl}
                                    alt="Screenshot preview"
                                    className="h-[44px] w-auto rounded border border-slate-700 shadow-sm opacity-90 object-cover"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setComposerFrameFile(null);
                                      setFrameDismissed(true);
                                    }}
                                    className="ms-1.5 inline-flex size-5 items-center justify-center rounded-full bg-slate-800 text-slate-400 hover:bg-red-600 hover:text-white text-xs transition"
                                    title={locale === 'ar' ? 'إزالة الصورة' : 'Remove image'}
                                  >
                                    &times;
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                          {isRecording ? (
                            <>
                              <div className="flex size-16 items-center justify-center rounded-full bg-red-500/20 ring-4 ring-red-500/30 animate-pulse">
                                <div className="size-4 rounded-full bg-red-500" />
                              </div>
                              <span className="text-xl font-bold tabular-nums text-red-400">{formatRecordingTime(recordingSeconds)}</span>
                              <p className="text-xs text-slate-500">Recording... tap Stop when done</p>
                              <button
                                type="button"
                                onClick={stopRecording}
                                className="flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700"
                              >
                                <Square className="size-4" />
                                {tx("Stop Recording")}
                              </button>
                            </>
                          ) : (
                            <>
                              <div className="flex size-16 items-center justify-center rounded-full bg-[#2D43D1]/20 ring-4 ring-[#2D43D1]/20">
                                <Mic className="size-8 text-[#2D43D1]" />
                              </div>
                              <p className="text-sm text-slate-400">{tx("Tap the button to start recording your voice note")}</p>
                              <button
                                type="button"
                                onClick={() => void startRecording()}
                                className="flex items-center gap-2 rounded-xl bg-[#2D43D1] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#2436b0]"
                              >
                                <Mic className="size-4" />
                                {tx("Start Recording")}
                              </button>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
                              <Mic className="size-4" />
                              Voice note recorded ({formatRecordingTime(recordingSeconds)})
                            </div>
                            {isCapturingMoment && !framePreviewUrl ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                <Loader2 className="size-3 animate-spin" />
                                {locale === 'ar' ? 'جاري الالتقاط…' : 'Capturing…'}
                              </span>
                            ) : framePreviewUrl ? (
                              <div className="relative flex items-center">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={framePreviewUrl}
                                  alt="Screenshot preview"
                                  className="h-[44px] w-auto rounded border border-slate-700 shadow-sm opacity-90 object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setComposerFrameFile(null);
                                    setFrameDismissed(true);
                                  }}
                                  className="ms-1.5 inline-flex size-5 items-center justify-center rounded-full bg-slate-800 text-slate-400 hover:bg-red-600 hover:text-white text-xs transition"
                                  title={locale === 'ar' ? 'إزالة الصورة' : 'Remove image'}
                                >
                                  &times;
                                </button>
                              </div>
                            ) : null}
                          </div>
                          {audioUrl && (
                            <audio controls src={audioUrl} className="w-full rounded-lg [&::-webkit-media-controls-panel]:bg-slate-900 [&::-webkit-media-controls-current-time-display]:text-white [&::-webkit-media-controls-time-remaining-display]:text-white" />
                          )}
                          <div className="flex justify-between gap-2">
                            <button
                              type="button"
                              onClick={clearRecording}
                              className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-400 hover:border-slate-500 hover:text-red-400"
                            >
                              <Trash2 className="size-3.5" />
                              {tx("Discard")}
                            </button>
                            <button
                              type="button"
                              onClick={() => void submitComposer()}
                              disabled={composerSubmitting}
                              className="flex items-center gap-2 rounded-xl bg-[#2D43D1] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#2436b0] disabled:opacity-50"
                            >
                              {composerSubmitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                              Send Voice Note
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          <aside className={`mt-[30px] w-full space-y-6 px-5 pb-4 sm:px-0 sm:pb-6 ${theaterMode ? '' : 'lg:sticky lg:top-[8.5rem] lg:mt-0 lg:pb-2'}`}>
          <div
            className="flex flex-col overflow-hidden rounded-2xl border border-[#E6EAF6] bg-white shadow-[0_1px_2px_rgba(10,16,51,0.04),0_12px_30px_-22px_rgba(45,70,232,0.35)]"
            style={playerHeight ? { height: playerHeight } : undefined}
          >
            <div role="tablist" className="flex shrink-0 border-b border-[#EEF1F8]">
              {([
                { key: 'lessons' as const, icon: Layers, label: locale === 'ar' ? 'الدروس' : 'Lessons', count: `${currentPartIndex + 1}/${partChapters.length}` },
                { key: 'discussions' as const, icon: MessageCircle, label: t('discussionsHeading'), count: String(discussions.length) },
              ]).map(({ key, icon: Icon, label, count }) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={sideTab === key}
                  onClick={() => setSideTab(key)}
                  className={`flex flex-1 items-center justify-center gap-2 border-b-2 px-3 py-3.5 text-sm font-bold transition ${sideTab === key ? 'border-[#E8766A] text-[#0A1033]' : 'border-transparent text-[#64748B] hover:text-[#2D46E8]'}`}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {label}
                  <span className="rounded-full bg-[#F4F6FD] px-2 py-0.5 text-[11px] font-bold text-[#64748B]" dir="ltr">{count}</span>
                </button>
              ))}
            </div>

            {/* Scrolls inside when the list is longer than the player, with no visible bar */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 [scrollbar-width:none] sm:p-4 [&::-webkit-scrollbar]:hidden">
              {sideTab === 'lessons' ? (
                <ol className="space-y-2">
                  {partChapters.map((ch, idx) => {
                    const active = String(ch.id) === String(chapterId);
                    const info = ch.attributes as { title?: string | null; duration?: string | null };
                    const title = info?.title?.trim() || t('partLabel', { number: idx + 1 });
                    const duration = info?.duration?.trim() || '';
                    const row = (locked: boolean) => (
                      <>
                        <span className={`relative grid size-11 shrink-0 place-items-center rounded-xl text-white ${locked ? 'bg-slate-300' : 'bg-gradient-to-br from-[#1F33C4] to-[#2D46E8]'}`}>
                          {locked ? <Lock className="size-4" aria-hidden /> : <Play className="size-4" fill="currentColor" aria-hidden />}
                          <span className="absolute -bottom-1.5 -end-1.5 grid size-5 place-items-center rounded-full bg-white text-[10px] font-bold text-[#0A1033] ring-1 ring-[#E6EAF6]" dir="ltr">{idx + 1}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-[#0A1033]">{title}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[#64748B]">
                            {duration ? (<><Clock className="size-3.5 shrink-0" aria-hidden /><span dir="ltr">{duration}</span></>) : t('partLabel', { number: idx + 1 })}
                          </span>
                        </span>
                        {active ? (
                          <span className="shrink-0 rounded-full bg-[#E6F7F4] px-2.5 py-1 text-[11px] font-bold text-[#0F9F8C]">{locale === 'ar' ? 'شغّال' : 'Playing'}</span>
                        ) : null}
                      </>
                    );
                    const pdfLesson =
                      !isStudentChapterVideoPlayable(ch) &&
                      isNoVideoUrl(ch.attributes.video) &&
                      firstPdfUrl(ch) != null &&
                      isStudentChapterPdfVisible(ch, courseLocked);
                    if (pdfLesson) {
                      return (
                        <li key={ch.id}>
                          <button
                            type="button"
                            onClick={() => setLessonPdf(ch)}
                            className="flex w-full items-center gap-3 rounded-2xl border border-transparent p-2.5 text-start transition hover:bg-[#F4F6FD]"
                          >
                            <span className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#1F33C4] to-[#2D46E8] text-white">
                              <FileText className="size-4" aria-hidden />
                              <span className="absolute -bottom-1.5 -end-1.5 grid size-5 place-items-center rounded-full bg-white text-[10px] font-bold text-[#0A1033] ring-1 ring-[#E6EAF6]" dir="ltr">{idx + 1}</span>
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-bold text-[#0A1033]">{title}</span>
                              <span className="mt-0.5 block text-xs text-[#64748B]">PDF</span>
                            </span>
                          </button>
                        </li>
                      );
                    }
                    return (
                      <li key={ch.id}>
                        {isStudentChapterVideoPlayable(ch) ? (
                          <Link
                            href={`/${locale}/student/courses/watch/${ch.id}`}
                            prefetch
                            aria-current={active ? 'true' : undefined}
                            className={`flex items-center gap-3 rounded-2xl border p-2.5 transition ${active ? 'border-[#2D46E8]/25 bg-[#EAEEFE]' : 'border-transparent hover:bg-[#F4F6FD]'}`}
                          >
                            {row(false)}
                          </Link>
                        ) : (
                          <span title={t('partLockedTooltip')} aria-disabled className="flex cursor-not-allowed items-center gap-3 rounded-2xl border border-transparent p-2.5 opacity-70">
                            {row(true)}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              ) : discussions.length === 0 ? (
                <p className="rounded-xl bg-[#F4F6FD] px-3 py-10 text-center text-sm text-[#64748B] sm:px-4">
                  {t('noDiscussions')}
                </p>
              ) : (
                <div className="space-y-3">
                  {discussions
                    .filter((d) => Boolean(discussionContent(d)))
                    .map((d, i) => (
                      <DiscussionNode
                        key={discussionKey(d, i)}
                        discussion={d}
                        locale={locale}
                        t={t}
                        replyToId={replyToId}
                        setReplyToId={setReplyToId}
                        replyText={replyText}
                        setReplyText={setReplyText}
                        replySubmitting={replySubmitting}
                        onSubmitReply={submitReply}
                        onPreviewImage={setPreviewImageUrl}
                      />
                    ))}
                </div>
              )}
            </div>
          </div>

          {examQuiz && (startExamHref || examLockedByActivation) ? (
            <div className="watch-dark flex flex-col items-stretch justify-between gap-3 overflow-hidden rounded-2xl border border-[#5c3d28]/80 bg-[#3d2818] px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
              <div className="flex min-w-0 items-center gap-3 text-sm font-semibold text-[#f5e6d6]">
                <FileText className="size-5 shrink-0 text-[#f59e0b]" aria-hidden />
                {t('examBannerText')}
              </div>
              {examLockedByActivation ? (
                <div className="flex min-w-0 flex-col items-stretch gap-2 sm:max-w-xs sm:items-end">
                  <p className="text-xs font-medium leading-snug text-[#fde68a]/95">
                    {tDetails('examsActivationRequired')}
                  </p>
                  <Link
                    href={backHref}
                    className="inline-flex shrink-0 items-center justify-center rounded-lg border border-white/35 bg-white/10 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-white/15"
                  >
                    {tDetails('examsActivateCourseForExam')}
                  </Link>
                </div>
              ) : startExamHref ? (
                <Link
                  href={startExamHref}
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[#f97316] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#ea580c]"
                >
                  {t('takeExam')}
                </Link>
              ) : null}
            </div>
          ) : null}
          </aside>
        </div>
      </div>

      {previewImageUrl && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewImageUrl(undefined)}
        >
          <div
            className="relative max-h-[90dvh] max-w-[90vw] overflow-auto rounded-xl bg-slate-900 shadow-2xl ring-1 ring-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewImageUrl} alt="Preview" className="max-h-[85dvh] max-w-[85vw] rounded-xl object-contain" />
            <button
              type="button"
              onClick={() => setPreviewImageUrl(undefined)}
              className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 text-lg leading-none"
            >
              &times;
            </button>
          </div>
        </div>
      )}
      <PdfPreviewModal
        open={lessonPdf != null}
        onClose={() => setLessonPdf(null)}
        pdfUrl={lessonPdf ? firstPdfUrl(lessonPdf) : null}
        title={lessonPdf?.attributes.title ?? ''}
        contentType="chapters"
        chapterId={lessonPdf ? Number(lessonPdf.id) : undefined}
        viewByMinute={lessonPdf?.attributes.view_by_minute || 30}
      />
    </>
  );
}

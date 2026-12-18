'use client';

import Cookies from 'js-cookie';
import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import Hls, { type ErrorData, ErrorDetails, Events, type HlsConfig } from 'hls.js';
import { toProxiedLearnooHlsUrl } from '@/src/lib/learnoo-hls-proxy';
import {
  choosePlayerFullscreenMode,
  currentFullscreenElement,
  elementFullscreenRequest,
  isNativeVideoPresentation,
  leaveNativeVideoPresentation,
  type NativeVideoPresentation,
  requestElementFullscreenWithFallback,
} from '@/src/lib/player-fullscreen';
import type { WatermarkResolution } from '@/src/lib/watermark-from-features';
import {
  isHlsStreamUrl,
  isMp4StreamUrl,
  isIOSDevice,
  isChapterOriginalVideoUrl,
} from '@/src/lib/video-stream-detect';
import type { WatermarkContentType } from '@/src/types/watermark-config';
import { HlsVideoCustomControls } from '@/components/student/watch/HlsVideoCustomControls';
import { StudentVideoStaticOverlay } from '@/components/student/watch/StudentVideoStaticOverlay';
import { VideoWatermark } from '@/components/student/watch/VideoWatermark';

const LOG_PREFIX = '[HlsVideoPlayer]';

export type HlsPlaybackMode = 'native-hls' | 'hls-mse' | 'unsupported-hls' | 'mp4-progressive';

/**
 * Learnoo serves the master at `.../playlist` (200, `application/vnd.apple.mpegurl`). The
 * `.../playlist.m3u8` alias is not valid on this API (404). Do **not** rewrite `/playlist` → `.m3u8`
 * up front. This helper is only used after a manifest **404** to try the alternate pattern used
 * by some other backends.
 */
function tryPlaylistM3u8FallbackUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const p = u.pathname;
    const lower = p.toLowerCase();
    if (lower.endsWith('.m3u8')) return null;
    if (lower.endsWith('/playlist') || lower.endsWith('/playlist/')) {
      const base = p.replace(/\/?$/, '');
      u.pathname = `${base}.m3u8`;
      return u.toString();
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Attach Bearer to HLS XHRs. When the master is loaded via same-origin `/api/learnoo-origin/…`,
 * `masterPlaylistUrl` resolves to `localhost` — use `apiMasterUrl` (original `https://api…/hls/…`)
 * so absolute `#EXT-X-KEY` URLs to `api.learnoo.app` still receive Authorization (fixes keyLoadError 401).
 */
function attachBearerForHlsXhr(
  xhr: XMLHttpRequest,
  requestUrl: string,
  masterPlaylistUrl: string,
  token: string,
  apiMasterUrl: string
): void {
  const resolveAgainstPage = (u: string): string => {
    const t = u.trim();
    if (/^https?:\/\//i.test(t)) return t;
    if (typeof window !== 'undefined') {
      try {
        return new URL(t, window.location.origin).href;
      } catch {
        /* fallthrough */
      }
    }
    return t;
  };

  const masterResolved = resolveAgainstPage(masterPlaylistUrl);

  let resolvedRequest: string;
  try {
    resolvedRequest = new URL(requestUrl, masterResolved).toString();
  } catch {
    return;
  }
  let masterHost: string;
  let requestHost: string;
  try {
    masterHost = new URL(masterResolved).hostname;
    requestHost = new URL(resolvedRequest).hostname;
  } catch {
    return;
  }

  // Segments sent by the storage server carry their own signed link: no token, and
  // without the header the browser needs no CORS preflight per segment.
  if (requestHost !== masterHost && /\.(ts|m4s)$/i.test(new URL(resolvedRequest).pathname)) {
    return;
  }

  let logicalMasterOnLearnoo = false;
  try {
    const h = new URL(apiMasterUrl.trim()).hostname;
    logicalMasterOnLearnoo = h === 'api.learnoo.app' || h.endsWith('.learnoo.app');
  } catch {
    /* ignore */
  }

  const masterOnLearnoo =
    logicalMasterOnLearnoo ||
    masterHost === 'api.learnoo.app' ||
    masterHost.endsWith('.learnoo.app');
  const requestOnLearnoo = requestHost === 'api.learnoo.app' || requestHost.endsWith('.learnoo.app');
  const sameHost = requestHost === masterHost;

  if (!(sameHost || (masterOnLearnoo && requestOnLearnoo))) {
    console.debug(`${LOG_PREFIX} xhrSetup skip Authorization (host gate)`, {
      requestHost,
      masterHost,
      logicalMasterOnLearnoo,
      requestUrl: resolvedRequest,
    });
    return;
  }

  xhr.setRequestHeader('Authorization', `Bearer ${token}`);
}

function videoErrorMessage(code: number | undefined): string {
  switch (code) {
    case MediaError.MEDIA_ERR_ABORTED:
      return 'MEDIA_ERR_ABORTED — fetch aborted';
    case MediaError.MEDIA_ERR_NETWORK:
      return 'MEDIA_ERR_NETWORK — network error while loading';
    case MediaError.MEDIA_ERR_DECODE:
      return 'MEDIA_ERR_DECODE — decode failed (codec / corrupt segment)';
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return 'MEDIA_ERR_SRC_NOT_SUPPORTED — MIME/codec not supported or invalid source';
    default:
      return `Unknown media error code: ${code ?? 'n/a'}`;
  }
}

function logVideoState(video: HTMLVideoElement, label: string): void {
  console.info(
    `${LOG_PREFIX} ${label} | readyState=${String(video.readyState)} networkState=${String(video.networkState)} currentSrc=${video.currentSrc || '(empty)'} paused=${String(video.paused)}`
  );
}

function parseHlsQualityLevelsFromManifest(
  manifestText: string
): Array<{ height?: number; bitrate?: number; index: number }> {
  const levels: Array<{ height?: number; bitrate?: number; index: number }> = [];
  const lines = manifestText.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const attrs = line.substring('#EXT-X-STREAM-INF:'.length).split(',');
    let height: number | undefined;
    let bitrate: number | undefined;

    for (const attr of attrs) {
      const [key, value] = attr.split('=').map((part) => part.trim());
      if (!key || value == null) continue;
      if (key === 'RESOLUTION') {
        const parts = value.split('x');
        const candidate = Number(parts[1]);
        if (Number.isFinite(candidate) && candidate > 0) {
          height = candidate;
        }
      }
      if (key === 'BANDWIDTH') {
        const candidate = Number(value);
        if (Number.isFinite(candidate) && candidate > 0) {
          bitrate = candidate;
        }
      }
    }

    levels.push({ index: levels.length, height, bitrate });
  }

  return levels;
}

/**
 * The quality a student picked in the gear menu stays their choice for every lesson
 * (e.g. 240p on a weak connection). Owner's decision (17 Dec 2026): there is no "Auto" any
 * more; the player stays on the picked quality, 480p until the student picks another, and
 * offers 240p when the connection cannot keep up.
 */
const SAVED_QUALITY_KEY = 'learnoo.videoQuality';
const DEFAULT_QUALITY = '480p';

function readSavedQuality(): string {
  try {
    const saved = typeof window === 'undefined' ? null : window.localStorage.getItem(SAVED_QUALITY_KEY);
    return saved && saved !== 'auto' ? saved : DEFAULT_QUALITY;
  } catch {
    return DEFAULT_QUALITY;
  }
}

function saveQuality(value: string): void {
  try {
    if (value === 'auto') window.localStorage.removeItem(SAVED_QUALITY_KEY);
    else window.localStorage.setItem(SAVED_QUALITY_KEY, value);
  } catch {
    // Private mode or storage full: the choice lasts for this lesson only.
  }
}

/**
 * Product requirement: the gear menu always offers every common quality from
 * 1080p (1920×1080) down to 144p, whether or not the video has a rendition at
 * that height (and even when it has a single one). Picking an unavailable
 * quality silently plays the closest real rendition at or below it.
 */
const ALWAYS_OFFERED_QUALITY_HEIGHTS = [1080, 720, 480, 360, 240, 144] as const;

/** Picks at or above this height play the best copy; lower ones the lightest. */
const HIGH_QUALITY_TIER_HEIGHT = 480;

function buildMergedQualityOptions(
  realLevels: Array<{ height?: number; bitrate?: number; index?: number }> = []
): QualityOption[] {

  const byHeight = new Map<number, { index: number; bitrate?: number }>();
  const unknownLevels: Array<{ index: number; bitrate?: number }> = [];

  for (let i = 0; i < realLevels.length; i += 1) {
    const level = realLevels[i];
    const index = level.index ?? i;
    const height = level.height;
    if (typeof height === 'number' && height > 0) {
      const existing = byHeight.get(height);
      if (!existing || (level.bitrate ?? 0) > (existing.bitrate ?? 0)) {
        byHeight.set(height, { index, bitrate: level.bitrate });
      }
    } else {
      unknownLevels.push({ index, bitrate: level.bitrate });
    }
  }

  const sortedRealHeightsDesc = [...byHeight.keys()].sort((a, b) => b - a);
  // Owner's rule (16 Dec 2026), same in the app: 1080p, 720p and 480p play the
  // best copy (480p); 360p, 240p and 144p play the light one (240p). A video
  // with a single copy plays it whatever is picked.
  const closestRealLevelIndex = (target: number): number | undefined => {
    if (sortedRealHeightsDesc.length === 0) return undefined;
    const height =
      target >= HIGH_QUALITY_TIER_HEIGHT
        ? sortedRealHeightsDesc[0]
        : sortedRealHeightsDesc[sortedRealHeightsDesc.length - 1];
    return byHeight.get(height)?.index;
  };

  const displayHeights = new Set<number>([...ALWAYS_OFFERED_QUALITY_HEIGHTS, ...sortedRealHeightsDesc]);
  const heightOptions: QualityOption[] = [...displayHeights]
    .sort((a, b) => b - a)
    .map((height) => {
      const real = byHeight.get(height);
      return {
        id: `${height}p`,
        label: `${height}p`,
        height,
        bitrate: real?.bitrate,
        realLevelIndex: real ? real.index : closestRealLevelIndex(height),
      };
    });

  const unknownOptions: QualityOption[] = unknownLevels
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))
    .map(({ index, bitrate }) => ({
      id: `level-${index}`,
      label: bitrate ? `${Math.round(bitrate / 1000)} kbps` : `Level ${index + 1}`,
      bitrate,
      realLevelIndex: index,
    }));

  return [...heightOptions, ...unknownOptions];
}

function logHlsError(data: ErrorData, masterUrl: string): void {
  const response = data.response as { code?: number; text?: string; url?: string } | undefined;
  const hintParts: string[] = [];

  if (
    data.details === ErrorDetails.MANIFEST_LOAD_ERROR ||
    data.details === ErrorDetails.MANIFEST_PARSING_ERROR ||
    data.details === ErrorDetails.LEVEL_LOAD_ERROR ||
    data.details === ErrorDetails.FRAG_LOAD_ERROR
  ) {
    hintParts.push(
      'Check Network tab: playlist/variant/segment status (401/403=CORS or auth), Content-Type (playlist: application/vnd.apple.mpegurl; segments: often video/mp2t), CORS Allow-Origin + Allow-Headers: Authorization.'
    );
  }
  if (data.details === ErrorDetails.KEY_LOAD_ERROR || data.details === ErrorDetails.KEY_LOAD_TIMEOUT) {
    hintParts.push(
      'AES-128 key request: ensure Authorization (and Cookie if used) reach /api/learnoo-origin and upstream /hls/key/… (see xhr KEY logs and server [learnoo-origin-proxy] logs).'
    );
  }
  if (data.mimeType) {
    hintParts.push(`Reported MIME: ${data.mimeType}`);
  }
  if (response?.code != null) {
    hintParts.push(`HTTP status: ${response.code}`);
    if (response.code === 0) {
      hintParts.push(
        'HTTP 0 usually means CORS/preflight blocked or request aborted; same-origin /api/learnoo-origin is used for Learnoo API URLs when possible.'
      );
    }
  }
  if (response?.text && response.text.length < 500) {
    hintParts.push(`bodySnippet=${response.text.slice(0, 200)}`);
  }

  const summary = [
    `masterUrl=${masterUrl}`,
    `fatal=${String(data.fatal)}`,
    `type=${String(data.type)}`,
    `details=${String(data.details)}`,
    data.url ? `url=${data.url}` : '',
    data.frag?.url ? `frag.url=${data.frag.url}` : '',
    data.reason ? `reason=${data.reason}` : '',
    data.error?.message ? `error.message=${data.error.message}` : '',
    response?.code != null ? `http=${String(response.code)}` : '',
    hintParts.length ? `hints=${hintParts.join('; ')}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const http = response?.code;
  const manifestNotFound =
    http === 404 && data.details === ErrorDetails.MANIFEST_LOAD_ERROR;
  if (manifestNotFound) {
    console.debug(`${LOG_PREFIX} Hls.Events.ERROR ${summary}`);
    return;
  }

  if (data.fatal) {
    console.error(`${LOG_PREFIX} Hls.Events.ERROR ${summary}`);
  } else {
    console.warn(`${LOG_PREFIX} Hls.Events.ERROR ${summary}`);
  }
}

function canPlayNativeHls(video: HTMLVideoElement): boolean {
  const types = ['application/vnd.apple.mpegurl', 'application/x-mpegURL'] as const;
  for (const t of types) {
    const r = video.canPlayType(t);
    if (r === 'probably' || r === 'maybe') return true;
  }
  return false;
}

function isLikelyAppleNativeHlsCapable(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /AppleWebKit/i.test(ua) && !/Chrome|CriOS|Edg|OPR|Firefox/i.test(ua);
}

/**
 * iOS's AVPlayer talks directly to the origin for progressive/byte-range
 * media rather than through the same-origin proxy (more reliable seeking).
 * That's fine for content the origin serves without auth — but our
 * authenticated original-file fallback route (`/v1/chapter/{id}/original-video`)
 * needs the proxy, since iOS media playback doesn't reliably carry the
 * student's auth cookie cross-origin and a direct request gets a 401,
 * which otherwise leaves the player stuck on "Switching playback method…".
 */
function resolveMediaSrcForPlatform(url: string, iosDevice: boolean): string {
  if (!iosDevice || isChapterOriginalVideoUrl(url)) {
    return toProxiedLearnooHlsUrl(url);
  }
  return url;
}

function logVideoElementError(
  video: HTMLVideoElement,
  mode: HlsPlaybackMode | 'rejected-non-hls'
): void {
  const ve = video.error;
  const code = ve?.code;
  const codePart =
    code == null ? 'mediaError=null' : `mediaError.code=${String(code)} (${videoErrorMessage(code)})`;
  const summary = [
    `mode=${mode}`,
    `currentSrc=${video.currentSrc || '(empty)'}`,
    `srcAttr=${video.getAttribute('src') ?? '(none)'}`,
    `networkState=${String(video.networkState)}`,
    `readyState=${String(video.readyState)}`,
    codePart,
  ].join(' | ');
  console.error(`${LOG_PREFIX} <video> error event ${summary}`);
}

/** Pause and clear element without calling `load()` — `load()` resets MSE and breaks hls.js lifecycle. */
function detachVideoSourceSoft(video: HTMLVideoElement): void {
  try {
    video.pause();
  } catch {
    /* ignore */
  }
  video.removeAttribute('src');
  video.srcObject = null;
}

export type OnFatalPlaybackError = (info: { reason: string; hlsDetails?: ErrorDetails }) => void;

type QualityOption = {
  id: string;
  label: string;
  height?: number;
  bitrate?: number;
  realLevelIndex?: number;
};

export type HlsVideoPlayerProps = {
  src: string;
  id?: string;
  className?: string;
  controls?: boolean;
  playsInline?: boolean;
  preload?: HTMLVideoElement['preload'];
  autoPlay?: boolean;
  muted?: boolean;
  poster?: string;
  children?: ReactNode;
  mp4FallbackUrl?: string;
  /** Shown while tearing down HLS and loading MP4 fallback. */
  switchingPlaybackLabel?: string;
  onFatalPlaybackError?: OnFatalPlaybackError;
  hlsConfig?: Partial<HlsConfig>;
  /** When true, native `controls` are disabled and a React control bar is shown (watermark-safe). */
  showCustomControls?: boolean;
  /** Platform feature watermark (`GET /v1/feature`). */
  showWatermark?: boolean;
  watermarkContentType?: WatermarkContentType;
  /** Server-resolved watermark until client `usePlatformFeature` succeeds. */
  initialWatermarkResolution?: WatermarkResolution | null;
  /** Top-left static student id badge (pointer-events none). */
  showStaticStudentOverlay?: boolean;
  /** Second line on static overlay (e.g. lecture / chapter title). */
  staticOverlaySubtitle?: string;
  /** Rendered inside the fullscreen wrapper above the video (e.g. Show/Hide PDF). */
  watchOverlay?: ReactNode;
  /** Always-visible layer over the video (views left, countdown, notices); stays in fullscreen. */
  viewOverlay?: ReactNode;
  /** Rendered inside the fullscreen wrapper below the video stage (e.g. PDF panel). */
  watchPanel?: ReactNode;
  /** Triggered when the user clicks the previous-chapter button. */
  onPrevChapter?: () => void;
  /** Triggered when the user clicks the next-chapter button. */
  onNextChapter?: () => void;
  /** Whether the previous-chapter action is currently enabled. */
  canPrevChapter?: boolean;
  /** Whether the next-chapter action is currently enabled. */
  canNextChapter?: boolean;
  /** Chapter title shown next to the info icon in the player controls. */
  chapterInfoTitle?: string;
  /** Whether the player is currently in theater (wider) mode. */
  theaterMode?: boolean;
  /** Toggle theater mode. */
  onToggleTheater?: () => void;
  /** Container ref for Level 2 DOM screenshot capture (targets the video stage). */
  containerRef?: React.Ref<HTMLDivElement>;
};

export const HlsVideoPlayer = forwardRef<HTMLVideoElement, HlsVideoPlayerProps>(
  function HlsVideoPlayer(
    {
      src,
      id,
      className,
      controls = true,
      playsInline = true,
      preload = 'metadata',
      autoPlay = false,
      muted = false,
      poster,
      children,
      onFatalPlaybackError,
      hlsConfig,
      mp4FallbackUrl = '',
      switchingPlaybackLabel,
      showCustomControls = false,
      showWatermark = true,
      watermarkContentType = 'chapters',
      initialWatermarkResolution = null,
      showStaticStudentOverlay = true,
      staticOverlaySubtitle,
      watchOverlay,
      viewOverlay,
      watchPanel,
      onPrevChapter,
      onNextChapter,
      canPrevChapter,
      canNextChapter,
      chapterInfoTitle,
      theaterMode,
      onToggleTheater,
      containerRef,
    },
    forwardedRef
  ) {
    const localRef = useRef<HTMLVideoElement | null>(null);
    /** Fullscreen target: video + watermark + custom controls stay in one subtree. */
    const videoWrapperRef = useRef<HTMLDivElement | null>(null);
    const hlsInstanceRef = useRef<Hls | null>(null);
    const [showControls, setShowControls] = useState(true);
    const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const [qualityOptions, setQualityOptions] = useState<QualityOption[]>(() =>
      buildMergedQualityOptions([])
    );
    const [selectedQuality, setSelectedQuality] = useState<string | 'auto'>(DEFAULT_QUALITY);
    const [autoQualityEnabled, setAutoQualityEnabled] = useState(false);
    /** The connection cannot keep up with the picked quality: offer the light one (240p). */
    const [weakNetworkOffer, setWeakNetworkOffer] = useState(false);
    const [showPlaybackSwitching, setShowPlaybackSwitching] = useState(false);
    /**
     * Fullscreen inside the page (the shell covers the viewport). Used where the
     * browser cannot fullscreen an element — iPhone Safari only offers its
     * native video player, which shows the video without the watermark.
     */
    const [inPageFullscreen, setInPageFullscreen] = useState(false);

    /**
     * In-page fullscreen (iPhone): the shell is `position: fixed` over the page, but an ancestor with its
     * own stacking context (the student layout wraps the page in `relative z-[1]`) traps it under the
     * page's fixed bars (the student bottom menu showed on top of the video). While it is on, every
     * ancestor's z-index / isolation / transform is neutralised (and restored on exit), the page stops
     * scrolling, and the shell takes the highest z-index, so the video covers the whole phone screen.
     */
    useEffect(() => {
      if (!inPageFullscreen) return;
      const shell = videoWrapperRef.current;
      if (!shell || typeof document === 'undefined') return;
      const touched: Array<{ el: HTMLElement; zIndex: string; isolation: string; transform: string; contain: string }> = [];
      for (let el = shell.parentElement; el && el !== document.body; el = el.parentElement) {
        touched.push({ el, zIndex: el.style.zIndex, isolation: el.style.isolation, transform: el.style.transform, contain: el.style.contain });
        el.style.zIndex = 'auto';
        el.style.isolation = 'auto';
        el.style.transform = 'none';
        el.style.contain = 'none';
      }
      const html = document.documentElement;
      const prevHtmlOverflow = html.style.overflow;
      const prevBodyOverflow = document.body.style.overflow;
      html.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      html.classList.add('lr-player-fullscreen');
      return () => {
        touched.forEach(({ el, zIndex, isolation, transform, contain }) => {
          el.style.zIndex = zIndex;
          el.style.isolation = isolation;
          el.style.transform = transform;
          el.style.contain = contain;
        });
        html.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
        html.classList.remove('lr-player-fullscreen');
      };
    }, [inPageFullscreen]);

    /**
     * Tracks whether native HLS is being used (iOS). When true, we must NOT
     * set `crossOrigin="anonymous"` on the `<video>` element because it
     * breaks Safari's internal HLS player entirely.
     */
    const [usingNativeHls, setUsingNativeHls] = useState(() => isIOSDevice());
    const onFatalPlaybackErrorRef = useRef(onFatalPlaybackError);
    const hlsConfigRef = useRef(hlsConfig);
    const revealControls = useCallback(() => {
      setShowControls(true);

      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }

      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
      }, 2000);
    }, []);
    // While the settings menu is open, suspend the auto-hide countdown
    // entirely — otherwise the control bar (and the open menu with it) can
    // disappear a couple seconds in, mid-interaction. Resume the normal
    // 2s-after-last-activity behavior once it's closed.
    const handleSettingsOpenChange = useCallback(
      (open: boolean) => {
        if (open) {
          if (controlsTimeoutRef.current) {
            clearTimeout(controlsTimeoutRef.current);
            controlsTimeoutRef.current = null;
          }
          setShowControls(true);
        } else {
          revealControls();
        }
      },
      [revealControls]
    );
    useEffect(() => {
      onFatalPlaybackErrorRef.current = onFatalPlaybackError;
      hlsConfigRef.current = hlsConfig;
    }, [onFatalPlaybackError, hlsConfig]);

    const setRefs = useCallback(
      (node: HTMLVideoElement | null) => {
        localRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          (forwardedRef as MutableRefObject<HTMLVideoElement | null>).current = node;
        }
      },
      [forwardedRef]
    );

    const setContainerRef = useCallback(
      (node: HTMLDivElement | null) => {
        if (typeof containerRef === 'function') {
          containerRef(node);
        } else if (containerRef && 'current' in containerRef) {
          (containerRef as MutableRefObject<HTMLDivElement | null>).current = node;
        }
      },
      [containerRef]
    );

    const nativeVideoControls = !showCustomControls && controls;

    const setQualityLevel = useCallback(
      (value: string | 'auto') => {
        const hls = hlsInstanceRef.current;

        if (value === 'auto') {
          if (hls) {
            hls.currentLevel = -1;
            hls.nextLevel = -1;
          }
          setAutoQualityEnabled(true);
          setSelectedQuality('auto');
          saveQuality('auto');
          return;
        }
        if (typeof value === 'string') saveQuality(value);

        const opt = qualityOptions.find((q) => q.id === value || q.label === value);
        if (
          opt &&
          typeof opt.realLevelIndex === 'number' &&
          opt.realLevelIndex >= 0 &&
          hls &&
          hls.levels &&
          hls.levels[opt.realLevelIndex]
        ) {
          hls.currentLevel = opt.realLevelIndex;
          hls.nextLevel = opt.realLevelIndex;
        } else if (
          hls &&
          typeof (value as any) === 'number' &&
          hls.levels &&
          hls.levels[value as any]
        ) {
          hls.currentLevel = value as any;
          hls.nextLevel = value as any;
        }

        setAutoQualityEnabled(false);
        setSelectedQuality(value);
      },
      [qualityOptions]
    );

    /**
     * The picked quality keeps stopping to load (twice within a minute, or once for more than
     * 3 s): offer the light copy. Not while seeking or before the video first plays, not when
     * the lightest copy already plays, and once per video when the student says no.
     */
    useEffect(() => {
      const video = localRef.current;
      if (!video || !src) return;
      let played = false;
      let declined = false;
      let stalls: number[] = [];
      let longStall: number | undefined;
      const lightestIndex = (): number | null => {
        const levels = hlsInstanceRef.current?.levels ?? [];
        if (levels.length < 2) return null;
        let best = 0;
        levels.forEach((l, i) => { if ((l.height ?? 0) < (levels[best].height ?? 0)) best = i; });
        return best;
      };
      const offer = () => {
        const hls = hlsInstanceRef.current;
        const lightest = lightestIndex();
        if (declined || !hls || null === lightest || hls.currentLevel === lightest || hls.loadLevel === lightest) return;
        setWeakNetworkOffer(true);
      };
      const onWaiting = () => {
        if (!played || video.seeking) return;
        const now = Date.now();
        stalls = [...stalls.filter((t) => now - t < 60_000), now];
        if (stalls.length >= 2) offer();
        window.clearTimeout(longStall);
        longStall = window.setTimeout(() => { if (!video.paused && video.readyState < 3 && !video.seeking) offer(); }, 3_000);
      };
      const onPlaying = () => { played = true; window.clearTimeout(longStall); };
      const onSeeking = () => window.clearTimeout(longStall);
      const onDeclined = () => { declined = true; };
      video.addEventListener('waiting', onWaiting);
      video.addEventListener('playing', onPlaying);
      video.addEventListener('seeking', onSeeking);
      video.addEventListener('learnoo-weak-network-declined', onDeclined);
      return () => {
        window.clearTimeout(longStall);
        video.removeEventListener('waiting', onWaiting);
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('seeking', onSeeking);
        video.removeEventListener('learnoo-weak-network-declined', onDeclined);
      };
    }, [src]);

    const acceptWeakNetworkOffer = useCallback(() => {
      setWeakNetworkOffer(false);
      const lowest = qualityOptions.filter((q) => typeof q.height === 'number').sort((a, b) => (a.height ?? 0) - (b.height ?? 0));
      const target = lowest.find((q) => q.id === '240p') ?? lowest[0];
      if (target) setQualityLevel(target.id);
    }, [qualityOptions, setQualityLevel]);

    const declineWeakNetworkOffer = useCallback(() => {
      setWeakNetworkOffer(false);
      localRef.current?.dispatchEvent(new Event('learnoo-weak-network-declined'));
    }, []);

    const onVideoSurfaceClick = useCallback(() => {
      if (!showCustomControls) return;
      const v = localRef.current;
      if (!v) return;
      if (v.paused) void v.play().catch(() => { });
      else v.pause();
    }, [showCustomControls]);

    useEffect(() => {
      if (!showCustomControls) return;
      const video = localRef.current;
      const wrapper = videoWrapperRef.current;
      if (!video || !wrapper || typeof document === 'undefined') return;

      /** Show the shell (video + watermark + controls) fullscreen instead. */
      const fullscreenShellInstead = () => {
        const req =
          choosePlayerFullscreenMode(wrapper, document) === 'element'
            ? elementFullscreenRequest(wrapper)
            : null;
        if (!req) {
          setInPageFullscreen(true);
          return;
        }
        requestElementFullscreenWithFallback(req, {
          enterInPage: () => setInPageFullscreen(true),
          leaveInPage: () => setInPageFullscreen(false),
          isElementFullscreen: () => {
            const fs = currentFullscreenElement(document) as Node | null;
            return Boolean(fs && (fs === wrapper || wrapper.contains(fs)));
          },
        });
      };

      // The <video> itself went fullscreen (browser shortcut / gesture): that
      // view has no watermark, so leave it and fullscreen the shell.
      const redirectVideoFullscreen = () => {
        if (currentFullscreenElement(document) !== video) return;
        const doc = document as any;
        if (typeof document.exitFullscreen === 'function') {
          void document
            .exitFullscreen()
            .then(fullscreenShellInstead)
            .catch(() => setInPageFullscreen(true));
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          try {
            doc.webkitExitFullscreen();
          } catch {
            /* ignore */
          }
          fullscreenShellInstead();
        }
      };

      // iPhone native player (pinch-out, native button) or Safari picture-in-picture:
      // both hide the watermark. Bring the video back inline at once; a
      // fullscreen attempt becomes the in-page fullscreen.
      const blockNativePresentation = () => {
        const native = video as HTMLVideoElement & NativeVideoPresentation;
        if (!isNativeVideoPresentation(native)) return;
        const wantedFullscreen =
          native.webkitDisplayingFullscreen || native.webkitPresentationMode === 'fullscreen';
        leaveNativeVideoPresentation(native);
        if (wantedFullscreen) setInPageFullscreen(true);
      };

      const onDblClick = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
      };

      document.addEventListener('fullscreenchange', redirectVideoFullscreen);
      document.addEventListener('webkitfullscreenchange', redirectVideoFullscreen);
      video.addEventListener('webkitbeginfullscreen', blockNativePresentation);
      video.addEventListener('webkitpresentationmodechanged', blockNativePresentation);
      video.addEventListener('dblclick', onDblClick);

      return () => {
        document.removeEventListener('fullscreenchange', redirectVideoFullscreen);
        document.removeEventListener('webkitfullscreenchange', redirectVideoFullscreen);
        video.removeEventListener('webkitbeginfullscreen', blockNativePresentation);
        video.removeEventListener('webkitpresentationmodechanged', blockNativePresentation);
        video.removeEventListener('dblclick', onDblClick);
      };
    }, [showCustomControls]);

    // In-page fullscreen: stop the page behind from scrolling; Escape leaves.
    useEffect(() => {
      if (!inPageFullscreen || typeof document === 'undefined') return;
      const html = document.documentElement;
      const body = document.body;
      const prevHtml = html.style.overflow;
      const prevBody = body.style.overflow;
      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setInPageFullscreen(false);
      };
      document.addEventListener('keydown', onKey);
      return () => {
        html.style.overflow = prevHtml;
        body.style.overflow = prevBody;
        document.removeEventListener('keydown', onKey);
      };
    }, [inPageFullscreen]);

    useEffect(() => {
      const video = localRef.current;
      const trimmedSrc = src.trim();
      const mp4Fb = mp4FallbackUrl.trim();
      if (!video || !trimmedSrc) {
        setShowPlaybackSwitching(false);
        return;
      }

      setShowPlaybackSwitching(false);
      setQualityOptions(buildMergedQualityOptions([]));
      setSelectedQuality(readSavedQuality());
      setAutoQualityEnabled(false);
      setWeakNetworkOffer(false);
      const iosDevice = isIOSDevice();
      let progressiveFallbackDone = false;

      const notifyFatal = (reason: string, hlsDetails?: ErrorDetails) => {
        const hlsPart = hlsDetails != null ? ` hlsDetails=${String(hlsDetails)}` : '';
        console.error(`${LOG_PREFIX} Fatal playback reason=${reason}${hlsPart} src=${trimmedSrc}`);
        onFatalPlaybackErrorRef.current?.({ reason, hlsDetails });
      };

      const attachVideoErrorListener = (mode: HlsPlaybackMode | 'rejected-non-hls') => {
        const onVideoElementError = () => {
          logVideoElementError(video, mode);

          if (mode === 'hls-mse') {
            return;
          }

          if (mode === 'mp4-progressive') {
            const veMp4 = video.error;
            const c = veMp4?.code;
            if (!veMp4 || c === MediaError.MEDIA_ERR_ABORTED) {
              return;
            }

            const currentSrc = video.getAttribute('src') || video.src;
            const proxiedPrimary = toProxiedLearnooHlsUrl(trimmedSrc);
            // Our authenticated original-file fallback route must never be
            // retried as a raw, unproxied request — iOS media playback can't
            // carry the auth token to a genuinely cross-origin URL, so that
            // always 401s. Collapsing this to the same value as proxiedPrimary
            // makes Steps A/B below no-ops for it instead of alternating
            // between a working and a permanently-broken URL.
            const directOriginPrimary = isChapterOriginalVideoUrl(trimmedSrc) ? proxiedPrimary : trimmedSrc;

            // Step A: If we started with proxy and it errored on iOS/Safari, switch to direct origin URL
            if (!progressiveFallbackDone && currentSrc === proxiedPrimary && directOriginPrimary !== currentSrc) {
              console.warn(`${LOG_PREFIX} proxied mp4 failed; switching to direct origin URL`, { directOriginPrimary });
              setShowPlaybackSwitching(true);
              detachVideoSourceSoft(video);
              video.src = directOriginPrimary;
              video.load();
              const clearSwitching = () => setShowPlaybackSwitching(false);
              video.addEventListener('loadeddata', clearSwitching, { once: true });
              video.addEventListener('error', clearSwitching, { once: true });
              return;
            }

            // Step B: If we started with direct origin and it errored, switch to proxied URL
            if (!progressiveFallbackDone && currentSrc === directOriginPrimary && proxiedPrimary !== currentSrc) {
              console.warn(`${LOG_PREFIX} direct origin mp4 failed; switching to proxied URL`, { proxiedPrimary });
              setShowPlaybackSwitching(true);
              detachVideoSourceSoft(video);
              video.src = proxiedPrimary;
              video.load();
              const clearSwitching = () => setShowPlaybackSwitching(false);
              video.addEventListener('loadeddata', clearSwitching, { once: true });
              video.addEventListener('error', clearSwitching, { once: true });
              return;
            }

            // Step C: Fall back to mp4Fb if available and distinct from trimmedSrc
            if (mp4Fb && mp4Fb !== trimmedSrc && !progressiveFallbackDone) {
              progressiveFallbackDone = true;
              const fallbackUrl = resolveMediaSrcForPlatform(mp4Fb, iosDevice);
              console.warn(`${LOG_PREFIX} mp4 progressive error; falling back to mp4Fb`, { fallbackUrl });
              setShowPlaybackSwitching(true);
              detachVideoSourceSoft(video);
              video.src = fallbackUrl;
              video.load();
              const clearSwitching = () => setShowPlaybackSwitching(false);
              video.addEventListener('loadeddata', clearSwitching, { once: true });
              video.addEventListener('error', clearSwitching, { once: true });
              return;
            }

            notifyFatal(videoErrorMessage(c));
            return;
          }

          const ve = video.error;
          const code = ve?.code;

          if (mode === 'native-hls' && (code == null || code === 0)) {
            return;
          }

          notifyFatal(videoErrorMessage(code));
        };

        video.addEventListener('error', onVideoElementError);
        return () => video.removeEventListener('error', onVideoElementError);
      };

      const isHls = isHlsStreamUrl(trimmedSrc);
      const isMp4 = isMp4StreamUrl(trimmedSrc);

      if (!isHls && isMp4) {
        console.info(`${LOG_PREFIX} hybrid`, {
          playbackMode: 'mp4',
          fallbackTriggered: false,
          note: 'primary progressive',
          isIOS: iosDevice,
        });
        const detach = attachVideoErrorListener('mp4-progressive');
        detachVideoSourceSoft(video);
        // On iOS Safari, AVPlayer connects directly to origin server for byte-ranges;
        // on desktop/Android MSE, same-origin proxy is used. Our authenticated
        // original-file fallback route is the exception — see resolveMediaSrcForPlatform().
        const progressiveSrc = resolveMediaSrcForPlatform(trimmedSrc, iosDevice);
        video.src = progressiveSrc;
        logVideoState(video, 'mp4 primary assign');
        return () => {
          detach();
          detachVideoSourceSoft(video);
        };
      }

      if (!isHls && !isMp4) {
        const candidateUrl = (mp4Fb && isMp4StreamUrl(mp4Fb)) ? mp4Fb : trimmedSrc;
        console.warn(`${LOG_PREFIX} hybrid`, {
          playbackMode: 'mp4',
          fallbackTriggered: candidateUrl === mp4Fb,
          note: 'attempting progressive playback for non-HLS source',
          isIOS: iosDevice,
        });
        const detach = attachVideoErrorListener('mp4-progressive');
        detachVideoSourceSoft(video);
        const candidateSrc = resolveMediaSrcForPlatform(candidateUrl, iosDevice);
        if (!iosDevice && !usingNativeHls) {
          video.crossOrigin = 'anonymous';
        } else {
          video.removeAttribute('crossorigin');
        }
        video.src = candidateSrc;
        logVideoState(video, 'mp4-fallback assign');
        return () => {
          detach();
          detachVideoSourceSoft(video);
        };
      }

      const apiMasterUrl = trimmedSrc;
      let manifestM3u8FallbackAttempted = false;
      const mseSupported = Hls.isSupported();
      const nativeAdvertised = canPlayNativeHls(video) || isLikelyAppleNativeHlsCapable();

      // iOS playback strategy:
      // - iOS 17.1+ supports Managed Media Source (MMS), so Hls.isSupported() returns true.
      //   hls.js via MMS allows crossOrigin="anonymous" → canvas frame-capture works for
      //   discussion screenshots. If hls.js/MMS fails, attemptMp4Fallback or native HLS
      //   will catch it via the existing error-recovery chain.
      // - Older iOS without MMS: Hls.isSupported() is false, skip straight to native HLS.
      //   crossOrigin is omitted → video plays reliably on iOS Safari.
      if (iosDevice && nativeAdvertised && !mseSupported) {
        console.info(
          `${LOG_PREFIX} iOS detected (no MSE/MMS) — forcing native HLS | nativeAdvertised=${String(nativeAdvertised)} | mseSupported=false | src=${apiMasterUrl}`
        );
        setUsingNativeHls(true);
        // Jump directly to the native HLS path below (skip the MSE block).
      } else if (mseSupported) {
        const masterUrl = toProxiedLearnooHlsUrl(apiMasterUrl);
        if (masterUrl !== apiMasterUrl) {
          console.info(`${LOG_PREFIX} same-origin HLS proxy (avoids CORS / XHR status 0)`, {
            api: apiMasterUrl,
            load: masterUrl,
          });
        }
        console.info(
          `${LOG_PREFIX} playbackMode=hls-mse | Hls.isSupported()=true (preferred over native) | nativeAdvertised=${String(nativeAdvertised)} | ABR startLevel=-1 | master=${masterUrl} | apiMaster=${apiMasterUrl}`
        );
        console.info(`${LOG_PREFIX} hybrid`, {
          playbackMode: 'hls',
          fallbackTriggered: false,
          mp4FallbackAvailable: Boolean(mp4Fb && isMp4StreamUrl(mp4Fb)),
        });

        const detachHlsUiError = attachVideoErrorListener('hls-mse');
        detachVideoSourceSoft(video);
        logVideoState(video, 'after soft reset (no load())');

        const userCfg = hlsConfigRef.current ?? {};
        const { xhrSetup: userXhrSetup, ...userCfgRest } = userCfg;

        const defaultConfig: Partial<HlsConfig> = {
          // Workers can break xhrSetup / debugging; keep off for reliable auth + logs.
          enableWorker: false,
          lowLatencyMode: false,
          startLevel: -1,
          // No automatic quality: the picked one plays (see readSavedQuality).
          capLevelToPlayerSize: false,
          maxBufferLength: 30,
          maxMaxBufferLength: 600,
          ...userCfgRest,
          xhrSetup(xhr, requestUrl) {
            userXhrSetup?.(xhr, requestUrl);
            const token = Cookies.get('token');
            const isKeyLike =
              /\/hls\/key\//i.test(requestUrl) ||
              /\/learnoo-origin\/hls\/key\//i.test(requestUrl) ||
              /\.key(\?|$)/i.test(requestUrl);
            if (isKeyLike) {
              console.info(`${LOG_PREFIX} XHR encryption key request`, {
                requestUrl,
                hasBearerToken: Boolean(token),
              });
            }
            if (!token) {
              console.warn(`${LOG_PREFIX} xhrSetup: Cookies.get('token') is empty — expect 401 on protected HLS`);
            } else {
              attachBearerForHlsXhr(xhr, requestUrl, masterUrl, token, apiMasterUrl);
            }
            const t0 = performance.now();
            xhr.addEventListener(
              'loadend',
              function xhrDebugLoadend() {
                xhr.removeEventListener('loadend', xhrDebugLoadend);
                const ct = xhr.getResponseHeader('Content-Type');
                const auth = xhr.getResponseHeader('Access-Control-Allow-Headers');
                const row: Record<string, unknown> = {
                  responseURL: xhr.responseURL || requestUrl,
                  status: xhr.status,
                  contentType: ct,
                  acAllowHeaders: auth,
                  ms: Math.round(performance.now() - t0),
                };
                if (isKeyLike) {
                  row.keyRequest = true;
                }
                console.info(`${LOG_PREFIX} XHR loadend`, row);
              },
              { once: true }
            );
          },
        };

        const hls = new Hls(defaultConfig);
        hlsInstanceRef.current = hls;
        setQualityOptions(buildMergedQualityOptions([]));
        setSelectedQuality(readSavedQuality());
        setAutoQualityEnabled(false);
        let networkFatalRetries = 0;
        const maxNetworkFatalRetries = 3;
        let mediaRecoverAttempts = 0;
        const maxMediaRecoverAttempts = 2;
        let detachMp4Ui: (() => void) | null = null;
        let hlsToMp4Done = false;

        // Segment, variant and key links are signed and expire (hours). A student who pauses
        // past that and presses play gets 403 on the next segment; hls.js does not retry 4xx and
        // `startLoad()` would reuse the same dead links, so the video froze on a spinner. The
        // master is not signed: loading it again hands out fresh links, then playback resumes
        // where it stopped. At most 3 refreshes in 2 minutes, so a real 403 still surfaces.
        let refreshingLinks = false;
        let linkRefreshResumeAt = 0;
        let linkRefreshPlay = false;
        let linkRefreshTimer: ReturnType<typeof setTimeout> | null = null;
        let linkRefreshTimes: number[] = [];
        const endLinkRefresh = () => {
          refreshingLinks = false;
          if (linkRefreshTimer) clearTimeout(linkRefreshTimer);
          linkRefreshTimer = null;
        };
        const isExpiredLinkError = (data: ErrorData): boolean => {
          const http = (data.response as { code?: number } | undefined)?.code;
          return (
            http === 403 &&
            (data.details === ErrorDetails.FRAG_LOAD_ERROR ||
              data.details === ErrorDetails.LEVEL_LOAD_ERROR ||
              data.details === ErrorDetails.KEY_LOAD_ERROR)
          );
        };
        const refreshExpiredLinks = (details: ErrorDetails): boolean => {
          if (refreshingLinks) return true;
          const now = Date.now();
          linkRefreshTimes = linkRefreshTimes.filter((t) => now - t < 120_000);
          if (linkRefreshTimes.length >= 3) return false;
          linkRefreshTimes.push(now);
          refreshingLinks = true;
          linkRefreshResumeAt = video.currentTime;
          linkRefreshPlay = !video.paused;
          networkFatalRetries = 0;
          console.warn(`${LOG_PREFIX} signed links expired (${details}) → reloading master for fresh links`, {
            resumeAt: linkRefreshResumeAt,
            play: linkRefreshPlay,
          });
          linkRefreshTimer = setTimeout(endLinkRefresh, 20_000);
          hls.loadSource(masterUrl);
          return true;
        };
        // The refresh worked once playback moves past the point it resumed from:
        // forget earlier attempts so only refreshes that fix nothing hit the limit.
        const onPlayingAfterLinkRefresh = () => {
          if (refreshingLinks && video.currentTime >= linkRefreshResumeAt + 2) {
            endLinkRefresh();
            linkRefreshTimes = [];
          }
        };
        video.addEventListener('timeupdate', onPlayingAfterLinkRefresh);
        hls.on(Events.DESTROYING, () => {
          video.removeEventListener('timeupdate', onPlayingAfterLinkRefresh);
          endLinkRefresh();
        });
        hls.on(Events.MANIFEST_PARSED, () => {
          if (!refreshingLinks) return;
          hls.startLoad(linkRefreshResumeAt);
          if (linkRefreshPlay) void video.play().catch(() => undefined);
        });

        const attemptMp4Fallback = (reason: string): boolean => {
          if (hlsToMp4Done) return false;
          const fb = mp4Fb;
          if (!fb || !isMp4StreamUrl(fb)) return false;
          hlsToMp4Done = true;
          console.info(`${LOG_PREFIX} hybrid`, {
            playbackMode: 'mp4',
            fallbackTriggered: true,
            fallbackReason: reason,
            mp4Url: fb,
          });
          setShowPlaybackSwitching(true);
          detachHlsUiError();
          try {
            hlsInstanceRef.current?.destroy();
          } catch {
            /* ignore */
          }
          hlsInstanceRef.current = null;
          detachVideoSourceSoft(video);
          detachMp4Ui = attachVideoErrorListener('mp4-progressive');
          video.src = resolveMediaSrcForPlatform(fb, iosDevice);
          logVideoState(video, 'after HLS→MP4 fallback assign');
          const clearSwitching = () => setShowPlaybackSwitching(false);
          video.addEventListener('loadeddata', clearSwitching, { once: true });
          video.addEventListener('error', clearSwitching, { once: true });
          return true;
        };

        // iOS-only: if hls.js MSE/MMS fails and no MP4 fallback is available,
        // fall back to native Safari HLS player (without crossOrigin) to ensure
        // video playback still works reliably on iOS.
        let nativeHlsFallbackDone = false;
        const attemptNativeHlsFallback = (reason: string): boolean => {
          if (!iosDevice || !nativeAdvertised || nativeHlsFallbackDone) return false;
          nativeHlsFallbackDone = true;
          console.warn(`${LOG_PREFIX} iOS hls.js MSE failed; falling back to native HLS (no crossOrigin)`, { reason });
          setShowPlaybackSwitching(true);
          setUsingNativeHls(true);
          detachHlsUiError();
          try {
            hlsInstanceRef.current?.destroy();
          } catch {
            /* ignore */
          }
          hlsInstanceRef.current = null;
          detachVideoSourceSoft(video);
          video.removeAttribute('crossorigin');
          const nativeUrl = toProxiedLearnooHlsUrl(apiMasterUrl);
          video.src = nativeUrl;
          video.load();
          logVideoState(video, 'after hls.js→native HLS fallback');
          const clearSwitching = () => setShowPlaybackSwitching(false);
          video.addEventListener('loadeddata', clearSwitching, { once: true });
          video.addEventListener('error', clearSwitching, { once: true });
          return true;
        };

        hls.on(Events.MANIFEST_LOADING, (_, url) => {
          console.info(`${LOG_PREFIX} MANIFEST_LOADING`, { url: url ?? masterUrl });
          logVideoState(video, 'on MANIFEST_LOADING');
        });

        let manifestLoadedQualityParsed = false;

        hls.on(Events.MANIFEST_LOADED, async (_, data) => {
          const text = data.networkDetails?.response?.text;
          const preview =
            typeof text === 'string' ? `${text.slice(0, 120)}${text.length > 120 ? '…' : ''}` : '(no text)';
          console.info(`${LOG_PREFIX} MANIFEST_LOADED`, {
            url: data.url,
            stats: data.stats,
            textPreview: preview,
          });

          if (!manifestLoadedQualityParsed && typeof text === 'string') {
            const fallbackLevels = parseHlsQualityLevelsFromManifest(text);
            if (fallbackLevels.length > 0) {
              const merged = buildMergedQualityOptions(fallbackLevels);
              console.info(`${LOG_PREFIX} MANIFEST_LOADED quality fallback parsed`, { merged });
              setQualityOptions(merged);
              setAutoQualityEnabled(hls.autoLevelEnabled);
              manifestLoadedQualityParsed = true;
            }
          }
        });

        hls.on(Events.MANIFEST_PARSED, (_, data) => {
          console.info(`${LOG_PREFIX} MANIFEST_PARSED`, {
            levels: data.levels?.length,
            firstLevel: data.firstLevel,
            audioTracks: data.audioTracks?.length,
            subtitleTracks: data.subtitleTracks?.length,
          });

          const levels = data.levels ?? hls.levels ?? [];
          let rawLevels: Array<{ height?: number; bitrate?: number; index: number }> = levels.map(
            (level, index) => ({
              index,
              height: level.height,
              bitrate: level.bitrate,
            })
          );

          if (rawLevels.length === 0) {
            const networkDetails = (data as any).networkDetails;
            if (typeof networkDetails?.response?.text === 'string') {
              rawLevels = parseHlsQualityLevelsFromManifest(networkDetails.response.text);
            }
          }

          const merged = buildMergedQualityOptions(rawLevels);
          setQualityOptions(merged);
          setAutoQualityEnabled(hls.autoLevelEnabled);

          // The student's quality (480p until they pick another) plays from the start of every
          // lesson and stays: there is no automatic switching any more.
          const saved = readSavedQuality();
          const playable = (q?: QualityOption) => Boolean(q && typeof q.realLevelIndex === 'number' && hls.levels[q.realLevelIndex]);
          const savedOption = [merged.find((q) => q.id === saved), merged.find((q) => q.id === DEFAULT_QUALITY), merged.find((q) => playable(q))].find(playable);
          if (savedOption && typeof savedOption.realLevelIndex === 'number') {
            hls.startLevel = savedOption.realLevelIndex;
            hls.currentLevel = savedOption.realLevelIndex;
            setAutoQualityEnabled(false);
            setSelectedQuality(savedOption.id);
          }
          // A video with a single copy (most older ones are 480p only) plays it whatever is
          // picked, so it shows no quality choice instead of one that changes nothing.
          if (hls.levels.length <= 1) setQualityOptions([]);

          logVideoState(video, 'on MANIFEST_PARSED');
        });

        hls.on(Events.LEVEL_LOADED, (_, data) => {
          console.info(`${LOG_PREFIX} LEVEL_LOADED`, {
            level: data.level,
            url: data.details?.url ?? data.networkDetails?.url,
          });
        });

        hls.on(Events.LEVEL_SWITCHED, (_, data) => {
          const level = hls.levels[data.level];
          const isAuto = hls.autoLevelEnabled;
          setAutoQualityEnabled(isAuto);
          if (isAuto) {
            setSelectedQuality('auto');
          }
          console.info(`${LOG_PREFIX} LEVEL_SWITCHED (current ABR)`, {
            levelIndex: data.level,
            height: level?.height,
            bitrate: level?.bitrate,
            url: level?.url?.[0],
          });
        });

        hls.on(Events.FRAG_LOADING, (_, data) => {
          console.debug(`${LOG_PREFIX} FRAG_LOADING`, {
            sn: data.frag.sn,
            level: data.frag.level,
            url: data.frag.url,
          });
        });

        hls.on(Events.FRAG_LOADED, (_, data) => {
          console.info(`${LOG_PREFIX} FRAG_LOADED`, {
            sn: data.frag.sn,
            level: data.frag.level,
            url: data.frag.url,
          });
        });

        hls.on(Events.KEY_LOADING, (_, data) => {
          const decrypt = (data.frag as { decryptdata?: { uri?: string } }).decryptdata;
          console.info(`${LOG_PREFIX} KEY_LOADING`, {
            sn: data.frag.sn,
            fragUrl: data.frag.url,
            keyUri: decrypt?.uri,
          });
        });

        hls.on(Events.KEY_LOADED, (_, data) => {
          console.info(`${LOG_PREFIX} KEY_LOADED`, { sn: data.frag.sn, fragUrl: data.frag.url });
        });

        hls.on(Events.MEDIA_ATTACHED, () => {
          // A link refresh already called loadSource(), which re-attaches the media itself.
          if (refreshingLinks) return;
          console.info(`${LOG_PREFIX} MEDIA_ATTACHED — scheduling loadSource()`, { masterUrl });
          logVideoState(video, 'on MEDIA_ATTACHED');
          hls.loadSource(masterUrl);
        });

        hls.on(Events.ERROR, (_, data) => {
          logHlsError(data, masterUrl);
          if (isExpiredLinkError(data) && refreshExpiredLinks(data.details)) return;
          if (!data.fatal) {
            console.warn(`${LOG_PREFIX} Hls non-fatal ERROR`, {
              type: data.type,
              details: data.details,
              url: data.url,
            });
            return;
          }

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            const http = (data.response as { code?: number } | undefined)?.code;

            if (
              (data.details === ErrorDetails.KEY_LOAD_ERROR || data.details === ErrorDetails.KEY_LOAD_TIMEOUT) &&
              (http === 401 || http === 403)
            ) {
              if (attemptMp4Fallback(`keyLoad_${String(http)}`)) return;
            }

            if (
              !manifestM3u8FallbackAttempted &&
              http === 404 &&
              data.details === ErrorDetails.MANIFEST_LOAD_ERROR
            ) {
              const alt = tryPlaylistM3u8FallbackUrl(trimmedSrc);
              const altProxied = alt ? toProxiedLearnooHlsUrl(alt) : null;
              if (alt && altProxied && altProxied !== masterUrl) {
                manifestM3u8FallbackAttempted = true;
                networkFatalRetries = 0;
                console.warn(`${LOG_PREFIX} MANIFEST 404 — retrying once with .m3u8 variant`, {
                  from: masterUrl,
                  to: altProxied,
                });
                hls.loadSource(altProxied);
                return;
              }
            }

            if (http === 404 && data.details === ErrorDetails.MANIFEST_LOAD_ERROR) {
              if (attemptMp4Fallback('manifest_404')) return;
            }

            if (networkFatalRetries < maxNetworkFatalRetries) {
              networkFatalRetries += 1;
              console.warn(
                `${LOG_PREFIX} Recovering NETWORK_ERROR (${String(networkFatalRetries)}/${String(maxNetworkFatalRetries)}) → startLoad()`
              );
              hls.startLoad();
              return;
            }

            if (attemptMp4Fallback(`network_fatal_${String(data.details)}_http_${String(http ?? 'na')}`)) {
              return;
            }
            if (attemptNativeHlsFallback(`network_fatal_${String(data.details)}_http_${String(http ?? 'na')}`)) {
              return;
            }

            notifyFatal(
              data.error?.message ?? 'Fatal network error after recovery attempts (check 401/CORS/MIME in Network tab).',
              data.details
            );
            hlsInstanceRef.current?.destroy();
            hlsInstanceRef.current = null;
            return;
          }

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            if (mediaRecoverAttempts < maxMediaRecoverAttempts) {
              mediaRecoverAttempts += 1;
              console.warn(
                `${LOG_PREFIX} Recovering MEDIA_ERROR (${String(mediaRecoverAttempts)}/${String(maxMediaRecoverAttempts)}) → recoverMediaError()`
              );
              hls.recoverMediaError();
              return;
            }
            if (attemptMp4Fallback(`media_error_${String(data.details)}`)) return;
            if (attemptNativeHlsFallback(`media_error_${String(data.details)}`)) return;
            notifyFatal(data.error?.message ?? 'Fatal media error after recovery attempts', data.details);
            hlsInstanceRef.current?.destroy();
            hlsInstanceRef.current = null;
            return;
          }

          if (attemptMp4Fallback(`fatal_other_${String(data.type)}_${String(data.details)}`)) return;
          if (attemptNativeHlsFallback(`fatal_other_${String(data.type)}_${String(data.details)}`)) return;

          notifyFatal(data.error?.message ?? `Fatal HLS error (${data.type})`, data.details);
          hlsInstanceRef.current?.destroy();
          hlsInstanceRef.current = null;
        });

        hls.attachMedia(video);
        logVideoState(video, 'after attachMedia (before MEDIA_ATTACHED fires)');

        return () => {
          detachHlsUiError();
          detachMp4Ui?.();
          try {
            hlsInstanceRef.current?.destroy();
          } catch {
            /* ignore */
          }
          hlsInstanceRef.current = null;
          detachVideoSourceSoft(video);
          setShowPlaybackSwitching(false);
          logVideoState(video, 'after cleanup');
        };
      }

      if (nativeAdvertised) {
        const isIOS = iosDevice;
        console.info(
          `${LOG_PREFIX} playbackMode=native-hls | Hls.isSupported()=${String(mseSupported)} | iOS=${String(isIOS)} | src=${apiMasterUrl}`
        );
        setUsingNativeHls(true);
        logVideoState(video, 'before native assign');
        let detachMp4Native: (() => void) | null = null;
        let nativeErrorFallbackDone = false;
        const onNativeError = () => {
          if (nativeErrorFallbackDone) return;
          logVideoElementError(video, 'native-hls');
          const ve = video.error;
          const code = ve?.code;
          if (code == null || code === 0 || code === MediaError.MEDIA_ERR_ABORTED) {
            return;
          }
          nativeErrorFallbackDone = true;
          if (mp4Fb && (isMp4StreamUrl(mp4Fb) || mp4Fb !== apiMasterUrl)) {
            console.warn(`${LOG_PREFIX} native HLS failed; falling back to MP4 progressive`, { mp4Fb });
            setShowPlaybackSwitching(true);
            detachVideoSourceSoft(video);
            detachMp4Native = attachVideoErrorListener('mp4-progressive');
            const fbSrc = resolveMediaSrcForPlatform(mp4Fb, iosDevice);
            if (!iosDevice) {
              video.crossOrigin = 'anonymous';
            } else {
              video.removeAttribute('crossorigin');
            }
            video.src = fbSrc;
            video.load();
            const clearSwitching = () => setShowPlaybackSwitching(false);
            video.addEventListener('loadeddata', clearSwitching, { once: true });
            video.addEventListener('error', clearSwitching, { once: true });
            return;
          }
          notifyFatal(videoErrorMessage(code));
        };

        video.addEventListener('error', onNativeError);
        const nativeUrl = toProxiedLearnooHlsUrl(apiMasterUrl);
        console.info(`${LOG_PREFIX} native HLS: setting video.src`, { nativeUrl, apiMasterUrl });
        detachVideoSourceSoft(video);
        video.removeAttribute('crossorigin');
        video.src = nativeUrl;
        // On iOS Safari, explicitly calling load() after setting src is required
        // for reliable playback start — without it the player can stall silently.
        video.load();
        logVideoState(video, 'after native assign + load()');
        return () => {
          video.removeEventListener('error', onNativeError);
          detachMp4Native?.();
          detachVideoSourceSoft(video);
        };
      }

      console.error(
        `${LOG_PREFIX} playbackMode=unsupported-hls | Hls.isSupported()=false and native HLS unavailable. src=${apiMasterUrl}`
      );
      if (mp4Fb && isMp4StreamUrl(mp4Fb)) {
        console.info(`${LOG_PREFIX} hybrid`, {
          playbackMode: 'mp4',
          fallbackTriggered: false,
          note: 'no HLS in browser; using MP4 progressive',
        });
        const detach = attachVideoErrorListener('mp4-progressive');
        detachVideoSourceSoft(video);
        const fbSrc = resolveMediaSrcForPlatform(mp4Fb, iosDevice);
        if (!iosDevice) {
          video.crossOrigin = 'anonymous';
        } else {
          video.removeAttribute('crossorigin');
        }
        video.src = fbSrc;
        logVideoState(video, 'mp4 assign (no HLS support in browser)');
        return () => {
          detach();
          detachVideoSourceSoft(video);
        };
      }
      const detachErrorUnsupported = attachVideoErrorListener('unsupported-hls');
      notifyFatal('HLS is not supported in this browser (no Media Source Extensions and no native HLS).');
      return () => {
        detachErrorUnsupported();
      };
    }, [src, mp4FallbackUrl, switchingPlaybackLabel]);

    const hasWatchPanel = Boolean(watchPanel);
    const viewportClass =
      className?.replace(/\bflex-1\b/g, '').trim() || 'aspect-video w-full max-w-full';

    const videoStageGrid = (
      <div className="relative grid h-full min-h-0  min-w-0 grid-cols-1 grid-rows-1">
        <div
          className="col-start-1 row-start-1 relative z-0 flex min-h-0 min-w-0 max-h-full max-w-full items-center justify-center"
          onClick={showCustomControls ? onVideoSurfaceClick : undefined}
        >
          {/* crossOrigin="anonymous" is needed for canvas frame-capture (discussion screenshots)
              but MUST be omitted on iOS native HLS — it completely breaks Safari's internal
              HLS player and causes "internet connection" errors. */}
          <video
            id={id}
            ref={setRefs}
            className="relative z-0 h-full w-full min-h-0 max-h-full max-w-full object-contain"
            controls={nativeVideoControls}
            controlsList={showCustomControls ? 'nofullscreen nodownload noremoteplayback' : undefined}
            disablePictureInPicture={showCustomControls}
            playsInline={playsInline}
            {...({ 'webkit-playsinline': 'true' } as any)}
            preload={preload}
            autoPlay={autoPlay}
            muted={muted}
            poster={poster}
            {...(isIOSDevice() || usingNativeHls ? {} : { crossOrigin: 'anonymous' as const })}
          >
            {children}
          </video>
        </div>
        {showWatermark ? (
          <div className="pointer-events-none absolute inset-0 z-20 col-start-1 row-start-1 overflow-hidden">
            <VideoWatermark
              videoRef={localRef}
              contentType={watermarkContentType}
              showWatermark={showWatermark}
              initialResolution={initialWatermarkResolution}
            />
          </div>
        ) : null}
        {showStaticStudentOverlay ? (
          <StudentVideoStaticOverlay subtitle={staticOverlaySubtitle} />
        ) : null}
        {showPlaybackSwitching ? (
          <div
            className="pointer-events-none col-start-1 row-start-1 z-[55] flex items-center justify-center self-stretch justify-self-stretch bg-black/65 px-4"
            role="status"
            aria-live="polite"
          >
            <span className="max-w-sm text-center text-sm font-medium text-white">
              {switchingPlaybackLabel ?? 'Switching playback method…'}
            </span>
          </div>
        ) : null}
      </div>
    );

    const wrapperClass = showCustomControls
      ? [
        inPageFullscreen
          ? 'fixed inset-0 z-[2147483000] flex h-[100dvh] w-[100dvw] max-w-none min-h-0 min-w-0 overflow-hidden bg-black'
          : 'relative flex min-h-0 min-w-0 w-full overflow-hidden bg-black',
        hasWatchPanel ? 'flex-col md:flex-row items-stretch gap-0' : 'flex-col',
        '[&:fullscreen]:flex [&:fullscreen]:h-full [&:fullscreen]:max-h-none [&:fullscreen]:w-full',
        hasWatchPanel ? 'md:[&:fullscreen]:flex-row [&:fullscreen]:flex-col [&:fullscreen]:items-stretch' : '',
      ]
        .filter(Boolean)
        .join(' ')
      : `relative overflow-hidden bg-black ${viewportClass}`;

    const videoColumn = (
      <div
        className={[
          'relative flex min-w-0 flex-col [:fullscreen_&]:h-full [:fullscreen_&]:min-h-0',
          hasWatchPanel
            ? 'w-full md:w-1/2 min-w-0 md:flex-[1_1_50%] md:basis-1/2'
            : 'w-full min-h-0 flex-1',
          inPageFullscreen ? 'min-h-0 flex-1' : '',
          hasWatchPanel
            ? '[&:fullscreen]:min-w-0 md:[&:fullscreen]:w-1/2 md:[&:fullscreen]:flex-[1_1_50%] md:[&:fullscreen]:basis-1/2 [&:fullscreen]:w-full'
            : '[&:fullscreen]:w-full [&:fullscreen]:flex-1',
        ].join(' ')}
      >
        <div
          ref={setContainerRef}
          className={
            inPageFullscreen
              ? 'group relative w-full min-h-0 flex-1 overflow-visible bg-black'
              : `group relative w-full shrink-0 overflow-visible bg-black ${viewportClass} [:fullscreen_&]:aspect-auto [:fullscreen_&]:h-full [:fullscreen_&]:min-h-0 [:fullscreen_&]:flex-1 [@media(orientation:landscape)_and_(max-height:540px)]:max-h-[calc(100svh-3.5rem)]`
          }
          onMouseMove={revealControls}
          onMouseEnter={revealControls}
          onTouchStart={revealControls}
        >
          {videoStageGrid}
          {showCustomControls ? (
            <HlsVideoCustomControls
              key={src}
              visible={showControls}
              videoRef={localRef}
              shellRef={videoWrapperRef}
              qualityOptions={qualityOptions}
              qualityValue={selectedQuality}
              onQualityChange={setQualityLevel}
              onSettingsOpenChange={handleSettingsOpenChange}
              endAction={watchOverlay}
              onPrevChapter={onPrevChapter}
              onNextChapter={onNextChapter}
              canPrevChapter={canPrevChapter}
              canNextChapter={canNextChapter}
              chapterInfoTitle={chapterInfoTitle}
              theaterMode={theaterMode}
              onToggleTheater={onToggleTheater}
              inPageFullscreen={inPageFullscreen}
              onInPageFullscreenChange={setInPageFullscreen}
            />
          ) : null}
          {weakNetworkOffer ? (
            <div dir="rtl" role="alertdialog" className="pointer-events-auto absolute inset-x-3 top-3 z-[10001] mx-auto max-w-md rounded-xl bg-black/85 p-3 text-sm text-white shadow-lg ring-1 ring-white/15 backdrop-blur">
              <p className="mb-2 leading-6">النت عندك ضعيف والفيديو بيقف. تنزل لجودة 240p عشان يكمل من غير توقف؟</p>
              <div className="flex gap-2">
                <button type="button" onClick={acceptWeakNetworkOffer} className="rounded-lg bg-[#2D43D1] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2438b5]">انزل لـ240p</button>
                <button type="button" onClick={declineWeakNetworkOffer} className="rounded-lg border border-white/30 px-3 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/10">لأ، خليها</button>
              </div>
            </div>
          ) : null}
          {viewOverlay ? (
            <div data-controls={showControls ? 'on' : 'off'} className="group/view pointer-events-none absolute inset-0 z-[10000]">
              {viewOverlay}
            </div>
          ) : null}
        </div>
      </div>
    );

    return (
      <div ref={videoWrapperRef} className={wrapperClass}>
        {videoColumn}
        {watchPanel ? (
          <div className={`watch-pdf-shell relative z-40 flex min-h-0 w-full md:w-1/2 min-w-0 md:flex-[1_1_50%] md:basis-1/2 flex-col overflow-hidden border-t md:border-t-0 md:border-s border-slate-600/90 bg-[#f1f5f9] ${inPageFullscreen ? 'h-1/2 md:h-full' : 'h-[520px] sm:h-[600px] md:h-auto md:aspect-video'} [&:fullscreen]:h-full [&:fullscreen]:max-h-none [&:fullscreen]:min-h-0 [&:fullscreen]:min-w-0 md:[&:fullscreen]:w-1/2 md:[&:fullscreen]:flex-[1_1_50%] md:[&:fullscreen]:basis-1/2 [&:fullscreen]:w-full md:[&:fullscreen]:border-t-0 md:[&:fullscreen]:border-s [&_.watch-pdf-scroll]:min-h-0 [&_.watch-pdf-scroll]:flex-1 [&_.watch-pdf-scroll]:overflow-y-auto`}>
            {watchPanel}
          </div>
        ) : null}
      </div>
    );
  }
);

HlsVideoPlayer.displayName = 'HlsVideoPlayer';

export { isHlsStreamUrl, isMp4StreamUrl } from '@/src/lib/video-stream-detect';

'use client';

import { useEffect, useRef, useState } from 'react';
import { Track, type LocalTrackPublication } from 'livekit-client';
import { useRoomContext } from '@livekit/components-react';
import { ChevronLeft, ChevronRight, Eraser, FileUp, Loader2, Pen, RotateCcw, Trash2, X } from 'lucide-react';
import type { LiveText } from './text';

const WIDTH = 1600;
const HEIGHT = 900;
const COLORS = ['#0F172A', '#2563EB', '#DC2626', '#16A34A', '#F59E0B'];
const MAX_PDF_PAGES = 300;

interface Stroke { color: string; width: number; points: [number, number][] }

/** What is shown: the blank board, or the pages of a file (PDF pages or pictures). */
interface Deck {
  name: string;
  count: number;
  /** Draws page `index` (0-based) as a picture, cached. */
  page: (index: number) => Promise<CanvasImageSource>;
  close: () => void;
}

async function pdfDeck(file: File): Promise<Deck> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const cache = new Map<number, Promise<HTMLCanvasElement>>();
  const render = async (index: number) => {
    const page = await doc.getPage(index + 1);
    const base = page.getViewport({ scale: 1 });
    // Sharp on the 1600×900 board, and no bigger (iPads have little memory).
    const viewport = page.getViewport({ scale: Math.min(WIDTH / base.width, HEIGHT / base.height) * 1.5 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    page.cleanup();
    return canvas;
  };
  return {
    name: file.name,
    count: Math.min(doc.numPages, MAX_PDF_PAGES),
    page: (index) => {
      if (!cache.has(index)) {
        // Keep a few pages around: the one shown and its neighbours.
        for (const key of [...cache.keys()]) if (Math.abs(key - index) > 2) cache.delete(key);
        cache.set(index, render(index));
      }
      return cache.get(index)!;
    },
    close: () => void doc.destroy(),
  };
}

async function imageDeck(files: File[]): Promise<Deck> {
  const urls = files.map((f) => URL.createObjectURL(f));
  const cache = new Map<number, Promise<HTMLImageElement>>();
  return {
    name: files.length === 1 ? files[0].name : `${files.length}`,
    count: files.length,
    page: (index) => {
      if (!cache.has(index)) {
        cache.set(index, new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = urls[index];
        }));
      }
      return cache.get(index)!;
    },
    close: () => urls.forEach((u) => URL.revokeObjectURL(u)),
  };
}

/**
 * The teacher's whiteboard. It is drawn on one canvas that is published as
 * the session's shared screen, so students on the website and the app see
 * it as video (view only, nothing to bypass) and the recording keeps it.
 *
 * The teacher can also open a file (PDF or pictures) on it and write over
 * each page. This is the "share" that works from any device's browser:
 * iPad, iPhone and Android browsers cannot share their screen at all.
 */
export default function Whiteboard({ t, onError }: { t: LiveText; onError?: () => void }) {
  const room = useRoomContext();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Strokes per page; key -1 is the blank board. */
  const strokesRef = useRef<Map<number, Stroke[]>>(new Map());
  const drawingRef = useRef<Stroke | null>(null);
  const backgroundRef = useRef<CanvasImageSource | null>(null);
  const deckRef = useRef<Deck | null>(null);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [color, setColor] = useState(COLORS[0]);
  const [eraser, setEraser] = useState(false);
  const [size, setSize] = useState(4);
  const [, setVersion] = useState(0);

  const pageKey = deck ? pageIndex : -1;
  const pageKeyRef = useRef(pageKey);
  pageKeyRef.current = pageKey;
  const strokes = () => {
    const key = pageKeyRef.current;
    if (!strokesRef.current.has(key)) strokesRef.current.set(key, []);
    return strokesRef.current.get(key)!;
  };

  const redraw = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const bg = backgroundRef.current as (CanvasImageSource & { width: number; height: number }) | null;
    if (bg && bg.width && bg.height) {
      const scale = Math.min(WIDTH / bg.width, HEIGHT / bg.height);
      const w = bg.width * scale;
      const h = bg.height * scale;
      ctx.drawImage(bg, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of [...strokes(), ...(drawingRef.current ? [drawingRef.current] : [])]) {
      // On a file page the eraser shows as a faint trail while dragging; on release it removes the ink it touched.
      ctx.strokeStyle = stroke.color === 'erase' ? 'rgba(148, 163, 184, 0.45)' : stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      stroke.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (stroke.points.length === 1) ctx.lineTo(stroke.points[0][0] + 0.1, stroke.points[0][1]);
      ctx.stroke();
    }
  };
  const redrawRef = useRef(redraw);
  redrawRef.current = redraw;

  // Publish the canvas as the shared screen while the board is open.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    redrawRef.current();
    const track = typeof canvas.captureStream === 'function' ? canvas.captureStream(15).getVideoTracks()[0] : undefined;
    if (!track) { onError?.(); return; }
    let publication: LocalTrackPublication | undefined;
    let cancelled = false;
    room.localParticipant
      .publishTrack(track, { name: 'whiteboard', source: Track.Source.ScreenShare, simulcast: false })
      .then((pub) => {
        publication = pub;
        if (cancelled) void room.localParticipant.unpublishTrack(track);
      })
      .catch(() => onError?.());
    // A still canvas sends no frames; repaint so late joiners get the board.
    const keepAlive = window.setInterval(() => redrawRef.current(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(keepAlive);
      if (publication) void room.localParticipant.unpublishTrack(track);
      track.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  // Show the current page of the open file.
  useEffect(() => {
    let stale = false;
    if (!deck) {
      backgroundRef.current = null;
      redrawRef.current();
      return;
    }
    setLoading(true);
    deck.page(pageIndex)
      .then((img) => { if (!stale) { backgroundRef.current = img; redrawRef.current(); } })
      .catch(() => { if (!stale) { backgroundRef.current = null; redrawRef.current(); } })
      .finally(() => { if (!stale) setLoading(false); });
    // Get the next page ready so turning is instant.
    if (pageIndex + 1 < deck.count) void deck.page(pageIndex + 1).catch(() => undefined);
    return () => { stale = true; };
  }, [deck, pageIndex]);

  useEffect(() => () => deckRef.current?.close(), []);

  const openFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    setLoading(true);
    try {
      const pdf = files.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
      const images = files.filter((f) => f.type.startsWith('image/'));
      const next = pdf ? await pdfDeck(pdf) : images.length ? await imageDeck(images) : null;
      if (!next) { window.alert(t.fileUnsupported); return; }
      deckRef.current?.close();
      deckRef.current = next;
      // A new file starts clean; the blank board keeps its own drawing.
      const blank = strokesRef.current.get(-1);
      strokesRef.current = new Map(blank ? [[-1, blank]] : []);
      setPageIndex(0);
      setDeck(next);
    } catch {
      window.alert(t.fileFailed);
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const closeFile = () => {
    deckRef.current?.close();
    deckRef.current = null;
    setDeck(null);
    setPageIndex(0);
  };
  const goTo = (index: number) => {
    if (!deck || index < 0 || index >= deck.count) return;
    drawingRef.current = null;
    setPageIndex(index);
  };

  const point = (event: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [((event.clientX - rect.left) / rect.width) * WIDTH, ((event.clientY - rect.top) / rect.height) * HEIGHT];
  };

  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = { color: eraser ? (deck ? 'erase' : '#FFFFFF') : color, width: eraser ? size * 6 : size, points: [point(event)] };
    redraw();
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current.points.push(point(event));
    redraw();
  };
  const up = () => {
    if (!drawingRef.current) return;
    const stroke = drawingRef.current;
    drawingRef.current = null;
    if (stroke.color === 'erase') eraseAlong(strokes(), stroke);
    else strokes().push(stroke);
    redraw();
    setVersion((v) => v + 1);
  };

  const tool = 'flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40';
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-800 p-2">
      <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl bg-white/95 px-3 py-2 shadow">
        <button type="button" className={`${tool} ${!eraser ? 'ring-2 ring-blue-500' : ''}`} title={t.pen} onClick={() => setEraser(false)}><Pen className="h-4 w-4" /></button>
        <button type="button" className={`${tool} ${eraser ? 'ring-2 ring-blue-500' : ''}`} title={t.eraser} onClick={() => setEraser(true)}><Eraser className="h-4 w-4" /></button>
        {COLORS.map((c) => (
          <button key={c} type="button" aria-label={c} onClick={() => { setColor(c); setEraser(false); }}
            className={`h-7 w-7 rounded-full border-2 ${color === c && !eraser ? 'border-blue-500 scale-110' : 'border-white'}`} style={{ background: c }} />
        ))}
        <input type="range" min={2} max={14} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-24" aria-label="size" />
        <button type="button" className={tool} title={t.undo} onClick={() => { strokes().pop(); redraw(); setVersion((v) => v + 1); }}><RotateCcw className="h-4 w-4" /></button>
        <button type="button" className={tool} title={t.clear} onClick={() => { strokesRef.current.set(pageKey, []); redraw(); setVersion((v) => v + 1); }}><Trash2 className="h-4 w-4" /></button>
        <span className="mx-1 h-6 w-px bg-slate-200" />
        <input ref={fileRef} type="file" accept="application/pdf,.pdf,image/*" multiple className="hidden" onChange={(e) => void openFiles(e.target.files)} />
        <button type="button" className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
          onClick={() => fileRef.current?.click()} disabled={loading} title={t.fileHint}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}{t.openFile}
        </button>
        {deck ? (
          <>
            <button type="button" className={tool} title={t.prevPage} onClick={() => goTo(pageIndex - 1)} disabled={pageIndex === 0}><ChevronRight className="h-4 w-4 ltr:rotate-180" /></button>
            <span className="min-w-[3.5rem] text-center text-xs font-bold text-slate-700" dir="ltr">{pageIndex + 1} / {deck.count}</span>
            <button type="button" className={tool} title={t.nextPage} onClick={() => goTo(pageIndex + 1)} disabled={pageIndex + 1 >= deck.count}><ChevronLeft className="h-4 w-4 ltr:rotate-180" /></button>
            <button type="button" className={tool} title={t.closeFile} onClick={closeFile}><X className="h-4 w-4" /></button>
          </>
        ) : null}
      </div>
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        className="max-h-full max-w-full touch-none rounded-lg bg-white shadow-lg" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}`, cursor: 'crosshair' }} />
    </div>
  );
}

/** On a file page the eraser takes away the ink it passes over (whole strokes), leaving the page itself. */
function eraseAlong(list: Stroke[], eraser: Stroke) {
  const reach = eraser.width / 2;
  for (let i = list.length - 1; i >= 0; i--) {
    const hit = list[i].points.some(([x, y]) => eraser.points.some(([ex, ey]) => Math.hypot(x - ex, y - ey) <= reach + list[i].width / 2));
    if (hit) list.splice(i, 1);
  }
}

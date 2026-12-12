'use client';

import { useEffect, useRef, useState } from 'react';
import { Track, type LocalTrackPublication } from 'livekit-client';
import { useRoomContext } from '@livekit/components-react';
import { Eraser, Pen, RotateCcw, Trash2 } from 'lucide-react';
import type { LiveText } from './text';

const WIDTH = 1600;
const HEIGHT = 900;
const COLORS = ['#0F172A', '#2563EB', '#DC2626', '#16A34A', '#F59E0B'];

interface Stroke { color: string; width: number; points: [number, number][] }

/**
 * The teacher's whiteboard. It is drawn on one canvas that is published as
 * the session's shared screen, so students on the website and the app see
 * it as video (view only, nothing to bypass) and the recording keeps it.
 */
export default function Whiteboard({ t, onError }: { t: LiveText; onError?: () => void }) {
  const room = useRoomContext();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const drawingRef = useRef<Stroke | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [eraser, setEraser] = useState(false);
  const [size, setSize] = useState(4);
  const [, setVersion] = useState(0);

  const redraw = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of [...strokesRef.current, ...(drawingRef.current ? [drawingRef.current] : [])]) {
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      stroke.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (stroke.points.length === 1) ctx.lineTo(stroke.points[0][0] + 0.1, stroke.points[0][1]);
      ctx.stroke();
    }
  };

  // Publish the canvas as the shared screen while the board is open.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    redraw();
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
    const keepAlive = window.setInterval(redraw, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(keepAlive);
      if (publication) void room.localParticipant.unpublishTrack(track);
      track.stop();
    };
  }, [room]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [((event.clientX - rect.left) / rect.width) * WIDTH, ((event.clientY - rect.top) / rect.height) * HEIGHT];
  };

  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = { color: eraser ? '#FFFFFF' : color, width: eraser ? size * 6 : size, points: [point(event)] };
    redraw();
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current.points.push(point(event));
    redraw();
  };
  const up = () => {
    if (!drawingRef.current) return;
    strokesRef.current.push(drawingRef.current);
    drawingRef.current = null;
    redraw();
    setVersion((v) => v + 1);
  };

  const tool = 'flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100';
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
        <button type="button" className={tool} title={t.undo} onClick={() => { strokesRef.current.pop(); redraw(); setVersion((v) => v + 1); }}><RotateCcw className="h-4 w-4" /></button>
        <button type="button" className={tool} title={t.clear} onClick={() => { strokesRef.current = []; redraw(); setVersion((v) => v + 1); }}><Trash2 className="h-4 w-4" /></button>
      </div>
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        className="max-h-full max-w-full touch-none rounded-lg bg-white shadow-lg" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}`, cursor: 'crosshair' }} />
    </div>
  );
}

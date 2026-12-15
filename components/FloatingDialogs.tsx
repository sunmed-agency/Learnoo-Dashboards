"use client";

import { useEffect } from "react";

/**
 * Every centred popup in the staff dashboards (owner, supervisor, teacher, support) moves and
 * resizes like a desktop window: drag it by its top edge, resize it from a bottom corner.
 * It finds the popups itself, so each page's modal needs no change: a full-screen overlay
 * (`fixed inset-0`, content centred) whose first child is a white panel. A popup can opt out
 * with `data-no-float` on the overlay. Phones keep the usual fixed popups.
 */

const MIN_WIDTH = 280;
const MIN_HEIGHT = 160;
const DRAG_ZONE = 44; // px from the panel's top where a press starts a drag
const INTERACTIVE = "input, textarea, select, button, a, label, video, audio, iframe, [contenteditable], [role=button], [role=slider], [data-no-drag]";

type Floating = { x: number; y: number; cleanup: () => void };
const floating = new WeakMap<HTMLElement, Floating>();

function isPopupOverlay(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement) || el.hasAttribute("data-no-float")) return false;
  const c = el.classList;
  if (!c.contains("fixed") || !c.contains("inset-0") || !c.contains("items-center") || !c.contains("justify-center")) return false;
  const panel = el.firstElementChild;
  return panel instanceof HTMLElement && panel.classList.contains("bg-white");
}

/** After a drag or resize, the release must not count as a click on the backdrop (which closes many popups). */
function swallowNextClick() {
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  window.addEventListener("click", stop, true);
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

function makeGrip(cursor: string, style: Partial<CSSStyleDeclaration>): HTMLDivElement {
  const grip = document.createElement("div");
  grip.setAttribute("aria-hidden", "true");
  grip.dataset.floatGrip = "1";
  grip.addEventListener("click", (e) => e.stopPropagation());
  Object.assign(grip.style, { position: "absolute", zIndex: "1", cursor, touchAction: "none" }, style);
  return grip;
}

function attach(overlay: HTMLElement) {
  const panel = overlay.firstElementChild as HTMLElement;
  if (floating.has(panel)) return;
  const state: Floating = { x: 0, y: 0, cleanup: () => {} };
  floating.set(panel, state);

  const apply = () => { panel.style.transform = `translate(${state.x}px, ${state.y}px)`; place(); };

  // Grips live on the overlay (not inside the panel, which may scroll) and follow the panel.
  const bar = makeGrip("move", { height: "12px", display: "flex", justifyContent: "center", alignItems: "flex-start" });
  const pill = document.createElement("div");
  Object.assign(pill.style, { width: "44px", height: "5px", marginTop: "4px", borderRadius: "999px", background: "rgba(100,116,139,.35)" });
  bar.appendChild(pill);
  const corners = (["right", "left"] as const).map((side) => {
    const grip = makeGrip(side === "right" ? "nwse-resize" : "nesw-resize", { width: "18px", height: "18px" });
    grip.style.backgroundImage = side === "right"
      ? "linear-gradient(135deg, transparent 55%, rgba(100,116,139,.45) 55%, rgba(100,116,139,.45) 62%, transparent 62%, transparent 75%, rgba(100,116,139,.45) 75%, rgba(100,116,139,.45) 82%, transparent 82%)"
      : "linear-gradient(225deg, transparent 55%, rgba(100,116,139,.45) 55%, rgba(100,116,139,.45) 62%, transparent 62%, transparent 75%, rgba(100,116,139,.45) 75%, rgba(100,116,139,.45) 82%, transparent 82%)";
    return { side, grip };
  });
  overlay.append(bar, ...corners.map((c) => c.grip));

  function place() {
    const r = panel.getBoundingClientRect();
    const o = overlay.getBoundingClientRect();
    Object.assign(bar.style, { left: `${r.left - o.left + 16}px`, top: `${r.top - o.top}px`, width: `${Math.max(0, r.width - 32)}px` });
    for (const { side, grip } of corners) {
      Object.assign(grip.style, {
        top: `${r.bottom - o.top - 18}px`,
        left: side === "right" ? `${r.right - o.left - 18}px` : `${r.left - o.left}px`,
      });
    }
  }

  // Drag: the bar, or a press on the panel's top strip that is not on a control.
  const startDrag = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const start = { px: event.clientX, py: event.clientY, x: state.x, y: state.y };
    const move = (e: PointerEvent) => {
      const r = panel.getBoundingClientRect();
      let x = start.x + e.clientX - start.px;
      let y = start.y + e.clientY - start.py;
      // Keep at least a strip of the window on screen.
      const dx = x - state.x, dy = y - state.y;
      if (r.right + dx < 80) x = state.x + 80 - r.right;
      if (r.left + dx > window.innerWidth - 80) x = state.x + window.innerWidth - 80 - r.left;
      if (r.top + dy < 0) y = state.y - r.top;
      if (r.top + dy > window.innerHeight - 48) y = state.y + window.innerHeight - 48 - r.top;
      state.x = x; state.y = y; apply();
    };
    const end = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); document.body.style.userSelect = ""; swallowNextClick(); };
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
  };
  const onPanelDown = (event: PointerEvent) => {
    const target = event.target as Element | null;
    if (!target || target.closest(INTERACTIVE)) return;
    if (event.clientY - panel.getBoundingClientRect().top > DRAG_ZONE) return;
    startDrag(event);
  };
  const onPanelHover = (event: PointerEvent) => {
    const target = event.target as Element | null;
    const top = event.clientY - panel.getBoundingClientRect().top <= DRAG_ZONE && !target?.closest(INTERACTIVE);
    panel.style.cursor = top ? "move" : "";
  };
  bar.addEventListener("pointerdown", startDrag);
  panel.addEventListener("pointerdown", onPanelDown);
  panel.addEventListener("pointermove", onPanelHover);

  // Resize from a bottom corner; the opposite corner stays put (the panel is centred).
  for (const { side, grip } of corners) {
    grip.addEventListener("pointerdown", (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const r = panel.getBoundingClientRect();
      const start = { px: event.clientX, py: event.clientY, w: r.width, h: r.height, x: state.x, y: state.y };
      Object.assign(panel.style, { maxWidth: "none", maxHeight: "none", width: `${r.width}px`, height: `${r.height}px` });
      if (getComputedStyle(panel).overflowY === "visible") panel.style.overflow = "auto";
      const move = (e: PointerEvent) => {
        const dxRaw = (e.clientX - start.px) * (side === "right" ? 1 : -1);
        const w = Math.min(window.innerWidth - 16, Math.max(MIN_WIDTH, start.w + dxRaw));
        const h = Math.min(window.innerHeight - 16, Math.max(MIN_HEIGHT, start.h + e.clientY - start.py));
        panel.style.width = `${w}px`;
        panel.style.height = `${h}px`;
        state.x = start.x + ((w - start.w) / 2) * (side === "right" ? 1 : -1);
        state.y = start.y + (h - start.h) / 2;
        apply();
      };
      const end = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); document.body.style.userSelect = ""; swallowNextClick(); };
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
    });
  }

  const observer = new ResizeObserver(place);
  observer.observe(panel);
  window.addEventListener("resize", place);
  place();

  state.cleanup = () => {
    observer.disconnect();
    window.removeEventListener("resize", place);
    panel.removeEventListener("pointerdown", onPanelDown);
    panel.removeEventListener("pointermove", onPanelHover);
    bar.remove();
    corners.forEach((c) => c.grip.remove());
  };
}

export default function FloatingDialogs() {
  useEffect(() => {
    if (!window.matchMedia("(min-width: 768px) and (pointer: fine)").matches) return;
    const attached = new Set<HTMLElement>();
    const scan = () => {
      document.querySelectorAll(".fixed.inset-0").forEach((el) => {
        if (isPopupOverlay(el)) { attach(el); attached.add(el.firstElementChild as HTMLElement); }
      });
      // Forget panels that left the page.
      attached.forEach((panel) => {
        if (!panel.isConnected) { floating.get(panel)?.cleanup(); floating.delete(panel); attached.delete(panel); }
      });
    };
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; scan(); });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
    return () => {
      observer.disconnect();
      attached.forEach((panel) => floating.get(panel)?.cleanup());
    };
  }, []);

  return null;
}

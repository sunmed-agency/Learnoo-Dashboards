"use client";

import { useEffect, useRef, useState } from "react";
import { SmilePlus } from "lucide-react";
import toast from "react-hot-toast";
import { discussionsApi } from "@/src/lib/api";

/** Same list and order as the server (DiscussionReaction::EMOJIS). */
export const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export interface ReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
  users: string[];
}

/** A message's reactions, kept locally so a tap shows at once, then confirmed by the server. */
export function useDiscussionReactions(discussion: any) {
  const id = discussion?.id;
  const [reactions, setReactions] = useState<ReactionSummary[]>(discussion?.attributes?.reactions ?? []);
  const [mine, setMine] = useState<string | null>(discussion?.attributes?.my_reaction ?? null);

  useEffect(() => {
    setReactions(discussion?.attributes?.reactions ?? []);
    setMine(discussion?.attributes?.my_reaction ?? null);
  }, [discussion?.attributes?.reactions, discussion?.attributes?.my_reaction]);

  const react = async (emoji: string) => {
    const before = { reactions, mine };
    const next = mine === emoji ? null : emoji;
    let list = reactions
      .map((r) => (r.mine ? { ...r, count: r.count - 1, mine: false } : r))
      .filter((r) => r.count > 0);
    if (next) {
      const found = list.find((r) => r.emoji === next);
      list = found
        ? list.map((r) => (r.emoji === next ? { ...r, count: r.count + 1, mine: true } : r))
        : [...list, { emoji: next, count: 1, mine: true, users: [] }];
      list.sort((a, b) => REACTION_EMOJIS.indexOf(a.emoji) - REACTION_EMOJIS.indexOf(b.emoji));
    }
    setReactions(list);
    setMine(next);
    try {
      const res: any = await discussionsApi.react(Number(id), emoji);
      setReactions(res?.data?.reactions ?? list);
      setMine(res?.data?.my_reaction ?? null);
    } catch (err: any) {
      setReactions(before.reactions);
      setMine(before.mine);
      toast.error(err?.message || "Error");
    }
  };

  return { reactions, mine, react };
}

/** The emoji under a message; staff can tap one to add or take off theirs. */
export function ReactionChips({ reactions, onToggle, dark = false }: { reactions: ReactionSummary[]; onToggle?: (emoji: string) => void; dark?: boolean }) {
  if (!reactions.length) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {reactions.map((r) => {
        const base = dark
          ? r.mine ? "border-[#6b7fee] bg-[#2D43D1]/30 text-white" : "border-slate-700 bg-slate-800/60 text-slate-200"
          : r.mine ? "border-[#2137D6] bg-[#E0E7FF] text-[#1E293B]" : "border-[#E2E8F0] bg-white text-[#475569]";
        return (
          <button
            key={r.emoji}
            type="button"
            disabled={!onToggle}
            onClick={() => onToggle?.(r.emoji)}
            title={r.users.join("، ")}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors ${base} ${onToggle ? "cursor-pointer hover:opacity-80" : "cursor-default"}`}
          >
            <span className="text-sm leading-none">{r.emoji}</span>
            {r.count > 1 && <span className="font-semibold">{r.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Smiley button next to Reply that opens the emoji row. */
export function ReactionPickerButton({ mine, onPick, title, dark = false }: { mine: string | null; onPick: (emoji: string) => void; title: string; dark?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${dark ? "hover:bg-white/10" : "hover:bg-[#F1F5F9]"} ${mine ? "text-base" : dark ? "text-slate-400 hover:text-white" : "text-[#64748B] hover:text-[#2137D6]"}`}
        title={title}
        aria-expanded={open}
      >
        {mine ? <span className="leading-none">{mine}</span> : <SmilePlus className="h-3.5 w-3.5" />}
      </button>
      {open && (
        <div className={`absolute top-8 z-30 flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white px-2 py-1 shadow-lg ${dark ? "start-0" : "end-0"}`}>
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onPick(emoji);
                setOpen(false);
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-lg transition-transform hover:scale-125 ${mine === emoji ? "bg-[#E0E7FF]" : ""}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

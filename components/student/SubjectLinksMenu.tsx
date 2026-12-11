"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { ExternalLink, Loader2, Users } from "lucide-react";
import { studentSubjectLinksApi } from "@/src/lib/api";
import { normalizeCourseSocialLinks } from "@/src/lib/normalize-social-links";
import type { Course, SocialLink } from "@/src/types";

type Group = { id: string; title: string; links: SocialLink[] };

/** The active links of each enrolled subject, without repeats; subjects with none are left out. */
export function subjectLinkGroups(courses: Course[]): Group[] {
  const groups: Group[] = [];
  for (const course of courses) {
    const seen = new Set<string>();
    const links = normalizeCourseSocialLinks(course).filter((link) => {
      const href = link.attributes.link.trim();
      if (!href || seen.has(href)) return false;
      seen.add(href);
      return true;
    });
    if (links.length > 0) groups.push({ id: String(course.id), title: String(course.attributes?.title ?? ""), links });
  }
  return groups;
}

function href(raw: string): string {
  const value = raw.trim();
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** "Subject links" in the student header: the WhatsApp groups, Telegram channels… of every enrolled subject. Same as the app. */
export default function SubjectLinksMenu() {
  const ar = useLocale() === "ar";
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const load = () => {
    setFailed(false);
    setGroups(null);
    studentSubjectLinksApi
      .courses()
      .then((res) => setGroups(subjectLinkGroups(Array.isArray(res?.data) ? res.data : [])))
      .catch(() => setFailed(true));
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && groups === null && !failed) load();
  };

  const label = ar ? "لينكات المواد" : "Subject links";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className="flex size-9 items-center justify-center rounded-full bg-gray-50 text-[var(--text-muted)] transition hover:bg-blue-50 hover:text-primary sm:size-10"
      >
        <Users className="size-[17px] sm:size-[19px]" aria-hidden />
      </button>

      {open && (
        <div role="dialog" aria-label={label} className="absolute end-0 top-11 z-50 w-[min(100vw-1.5rem,360px)] overflow-hidden rounded-2xl border border-[var(--border-color)] bg-white shadow-xl sm:top-12">
          <div className="px-4 pb-2 pt-4">
            <p className="text-sm font-bold text-[#0A1033]">{label}</p>
            <p className="mt-0.5 text-xs text-[#64748B]">{ar ? "جروبات وقنوات كل مادة إنت مشترك فيها." : "The groups and channels of every subject you are enrolled in."}</p>
          </div>
          <div className="max-h-[60vh] overflow-y-auto px-3 pb-3">
            {failed ? (
              <div className="py-6 text-center text-sm text-[#64748B]">
                <p>{ar ? "تعذّر تحميل اللينكات." : "Could not load the links."}</p>
                <button type="button" onClick={load} className="mt-2 font-bold text-[var(--primary)]">{ar ? "حاول تاني" : "Try again"}</button>
              </div>
            ) : groups === null ? (
              <div className="flex justify-center py-6"><Loader2 className="size-5 animate-spin text-[var(--primary)]" aria-hidden /></div>
            ) : groups.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#64748B]">{ar ? "لسه مفيش لينكات للمواد اللي إنت مشترك فيها." : "No links yet for the subjects you are enrolled in."}</p>
            ) : (
              <ul className="space-y-3">
                {groups.map((group) => (
                  <li key={group.id} className="rounded-xl border border-[#E8ECFF] bg-[#F9FAFF] p-3">
                    <p className="mb-2 text-sm font-bold text-[#1F2937]">{group.title}</p>
                    <div className="flex flex-wrap gap-2">
                      {group.links.map((link) => (
                        <a
                          key={link.id}
                          href={href(link.attributes.link)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ backgroundColor: link.attributes.color || "#2D46E8" }}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-white transition hover:opacity-90"
                        >
                          <span className="truncate">{link.attributes.title || link.attributes.subtitle}</span>
                          <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                        </a>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

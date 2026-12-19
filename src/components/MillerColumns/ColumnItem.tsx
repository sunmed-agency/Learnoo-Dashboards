import React, { useState, useRef, useEffect, forwardRef } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "next-intl";
import {
  Building2,
  Award,
  MapPin,
  Folder,
  BookOpen,
  FileVideo,
  FileText,
  Plus,
  Edit,
  Trash2,
  ChevronRight,
  GraduationCap,
  Copy,
  ArrowRightLeft,
  Eye,
  EyeOff,
} from "lucide-react";
import toast from "react-hot-toast";
import { categoryStatusApi } from "@/src/lib/api";
import type { TreeNode } from "./useMillerState";
import { useCurrentUser } from "@/src/hooks/useAuth";
import { useStaffScope } from "@/src/hooks/useStaffScope";
import { can, canTree, lessonKinds, type LessonKind } from "@/src/lib/permissions";
import { useTx } from '@/src/lib/ui-text';
import { LiveLessonTag } from '@/components/live-sessions/LiveLessonInfo';
import type { Chapter } from '@/src/types';

interface ColumnItemProps {
  item: TreeNode;
  isSelected: boolean;
  searchQuery: string;
  onSelect: () => void;
  onEdit: (node: TreeNode) => void;
  onDelete: (node: TreeNode) => void;
  onAdd: (type: TreeNode["type"], parentId: string, subType?: string) => void;
  onCopyMove?: (node: TreeNode, mode: "copy" | "move") => void;
  onStatusChanged?: () => void;
  isInstructor: boolean;
}

const FOLDER_TYPES = ["university", "center", "faculty", "department"];

function escapeRegExp(val: string) {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightText(text: string, search: string) {
  if (!search.trim()) return <span>{text}</span>;
  const regex = new RegExp(`(${escapeRegExp(search)})`, "gi");
  const parts = text.split(regex);
  return (
    <span>
      {parts.map((part, i) =>
        regex.test(part) ? (
          <mark
            key={i}
            className="bg-yellow-100 text-yellow-900 border-b border-yellow-300 font-medium px-0.5 rounded-sm"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </span>
  );
}

function getNodeIcon(type: TreeNode["type"]) {
  switch (type) {
    case "university":
      return <Building2 className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />;
    case "faculty":
      return <Award className="w-3.5 h-3.5 text-pink-500 flex-shrink-0" />;
    case "center":
      return <MapPin className="w-3.5 h-3.5 text-teal-500 flex-shrink-0" />;
    case "department":
      return <Folder className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />;
    case "course":
      return <BookOpen className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />;
    case "lecture":
      return <FileVideo className="w-3.5 h-3.5 text-purple-500 flex-shrink-0" />;
    case "chapter":
      return <FileText className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />;
    case "note":
      return <FileText className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />;
    default:
      return <Folder className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />;
  }
}

// Small icon button used for all inline actions - note: may receive ref from parent
const ActionBtn = forwardRef<HTMLButtonElement, {
  onClick: (e: React.MouseEvent) => void;
  title: string;
  className?: string;
  children: React.ReactNode;
  /** Not allowed for this user: not shown. */
  hidden?: boolean;
}>(({ onClick, title, className = "", children, hidden }, ref) => {
  if (hidden) return null;
  return (
    <button
      ref={ref}
      onClick={(e) => { e.stopPropagation(); onClick(e); }}
      title={title}
      className={`p-1 rounded transition-colors ${className}`}
    >
      {children}
    </button>
  );
});
ActionBtn.displayName = "ActionBtn";

export function ColumnItem({
  item,
  isSelected,
  searchQuery,
  onSelect,
  onEdit,
  onDelete,
  onAdd,
  onCopyMove,
  onStatusChanged,
  isInstructor,
}: ColumnItemProps) {
  const tx = useTx();
  const locale = useLocale();
  const { user } = useCurrentUser();
  // Supervisors see only the add / edit / delete buttons they were given (per section), and staff
  // assigned to part of the plan only inside it.
  const { canNode } = useStaffScope();
  const changeable = canNode(item.id, (item.data as { attributes?: { course_id?: number | string | null } } | undefined)?.attributes?.course_id);
  const hasChildren = item.children && item.children.length > 0;
  // Folders: draft (hidden from students with everything inside) or active.
  const isFolder = FOLDER_TYPES.includes(item.type);
  const folder = (item.data as { id?: string | number; attributes?: { status?: string; hidden?: boolean } } | undefined);
  const [savedStatus, setSavedStatus] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  useEffect(() => setSavedStatus(null), [folder?.attributes?.status]);
  const isDraft = isFolder && (savedStatus ?? folder?.attributes?.status) === "inactive";
  // Active itself, but inside a draft folder.
  const hiddenByParent = isFolder && !isDraft && folder?.attributes?.hidden === true && savedStatus === null;
  const toggleStatus = async () => {
    if (savingStatus || folder?.id == null) return;
    const next = isDraft ? "active" : "inactive";
    setSavingStatus(true);
    try {
      await categoryStatusApi.set(folder.id, next);
      setSavedStatus(next);
      toast.success(tx(next === "inactive" ? "Folder is now a draft: hidden from students" : "Folder is now active: visible to students"));
      onStatusChanged?.();
    } catch {
      toast.error(tx("Could not change the folder status"));
    } finally {
      setSavingStatus(false);
    }
  };
  const [addDropdownOpen, setAddDropdownOpen] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number } | null>(null);

  const openDropdown = () => {
    if (addButtonRef.current) {
      const rect = addButtonRef.current.getBoundingClientRect();
      const menuWidth = 176; // w-44
      setDropdownPos({
        top: rect.bottom + 4,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8)),
      });
    }
    setAddDropdownOpen((prev) => !prev);
  };

  // Close on scroll/resize/outside click so it doesn't float stale
  useEffect(() => {
    if (!addDropdownOpen) return;

    const close = () => setAddDropdownOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);

    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [addDropdownOpen]);

  // ── Add buttons ────────────────────────────────────────────────────────────
  const renderAddButtons = () => {
    if (isInstructor && !["course", "lecture", "chapter", "note"].includes(item.type)) return null;
    switch (item.type) {
      case "university":
        if (isInstructor) return null;
        return (
          <>
            <ActionBtn hidden={!canTree(user, "center", "create")} onClick={() => onAdd("center", item.id)} title={tx("Add Center")} className="text-teal-500 hover:bg-teal-50">
              <MapPin className="w-3 h-3" />
            </ActionBtn>
            {/* <ActionBtn hidden={!canTree(user, "faculty", "create")} onClick={() => onAdd("faculty", item.id)} title={tx("Add Faculty")} className="text-pink-500 hover:bg-pink-50">
              <Award className="w-3 h-3" />
            </ActionBtn> */}
          </>
        );
      case "center":
        if (isInstructor) return null;
        return (
          <ActionBtn hidden={!canTree(user, "faculty", "create")} onClick={() => onAdd("faculty", item.id)} title={tx("Add Faculty")} className="text-pink-500 hover:bg-pink-50">
            <Award className="w-3 h-3" />
          </ActionBtn>
        );
      case "faculty":
        if (isInstructor) return null;
        return (
          <ActionBtn hidden={!canTree(user, "department", "create")} onClick={() => onAdd("department", item.id)} title={tx("Add Department")} className="text-blue-500 hover:bg-blue-50">
            <GraduationCap className="w-3 h-3" />
          </ActionBtn>
        );
      case "department":
        return (
          <>
            {!isInstructor && (
              <ActionBtn hidden={!canTree(user, "department", "create")} onClick={() => onAdd("department", item.id)} title={tx("Add Sub-Department")} className="text-blue-400 hover:bg-blue-50">
                <GraduationCap className="w-3 h-3" />
              </ActionBtn>
            )}
            <ActionBtn hidden={!canTree(user, "course", "create")} onClick={() => onAdd("course", item.id)} title={tx("Add Course")} className="text-amber-500 hover:bg-amber-50">
              <BookOpen className="w-3 h-3" />
            </ActionBtn>
          </>
        );
      case "course":
        return (
          <>
            <ActionBtn hidden={!canTree(user, "lecture", "create")} onClick={() => onAdd("lecture", item.id)} title={tx("Add Lecture")} className="text-purple-500 hover:bg-purple-50">
              <Plus className="w-3 h-3" />
            </ActionBtn>
            <ActionBtn hidden={!canTree(user, "note", "create")} onClick={() => onAdd("note", item.id)} title={tx("Add Note")} className="text-slate-500 hover:bg-slate-50">
              <FileText className="w-3 h-3" />
            </ActionBtn>
          </>
        );
      case "lecture":
        return (
          <div className="relative">
            <ActionBtn
              ref={addButtonRef}
              hidden={!canTree(user, "chapter", "create") || lessonKinds(user).length === 0}
              onClick={() => openDropdown()}
              title={tx("Add Lesson")}
              className={addDropdownOpen ? "text-orange-600 bg-orange-100" : "text-orange-400 hover:bg-orange-50"}
            >
              <Plus className="w-3 h-3" />
            </ActionBtn>
            {addDropdownOpen &&
              dropdownPos &&
              createPortal(
                <>
                  {/* invisible overlay to catch outside clicks */}
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setAddDropdownOpen(false)}
                  />
                  <div
                    className="fixed w-44 bg-white rounded-xl shadow-xl border border-gray-100 py-1 z-50"
                    style={{ top: dropdownPos.top, left: dropdownPos.left }}
                  >
                    {[
                      { label: "Video and PDF", subType: "video-pdf" },
                      { label: "Video Only", subType: "video" },
                      { label: "PDF Only", subType: "pdf" },
                      // { label: "Rich Text", subType: "rich-text" },
                    ].filter(({ subType }) => lessonKinds(user).includes(subType as LessonKind)).map(({ label, subType }) => (
                      <button
                        key={subType}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdd("chapter", item.id, subType);
                          setAddDropdownOpen(false);
                        }}
                        className="w-full text-start px-4 py-2 text-xs text-gray-700 hover:bg-orange-50 hover:text-orange-600 flex items-center gap-2"
                      >
                        <Plus className="w-3 h-3" /> {tx(label)}
                      </button>
                    ))}
                  </div>
                </>,
                document.body
              )}
          </div>
        );
      default:
        return null;
    }
  };

  // ── Copy/Move for chapters ─────────────────────────────────────────────────
  const renderCopyMove = () => {
    if (item.type !== "chapter" || !onCopyMove) return null;
    return (
      <>
        <ActionBtn hidden={!canTree(user, "chapter", "create")} onClick={() => onCopyMove(item, "copy")} title={tx("Copy")} className="text-blue-400 hover:bg-blue-50">
          <Copy className="w-3 h-3" />
        </ActionBtn>
        <ActionBtn hidden={!canTree(user, "chapter", "edit")} onClick={() => onCopyMove(item, "move")} title={tx("Move")} className="text-purple-400 hover:bg-purple-50">
          <ArrowRightLeft className="w-3 h-3" />
        </ActionBtn>
      </>
    );
  };

  const createdAt = (item.data as any)?.attributes?.created_at || (item.data as any)?.created_at;

  return (
    <div
      onClick={onSelect}
      className={`relative flex flex-col gap-1 px-3 py-2 rounded-xl text-xs transition-all duration-150 cursor-pointer border-l-2 select-none ${isSelected
        ? "bg-blue-50/70 border-blue-500 text-blue-700"
        : "border-transparent hover:bg-slate-50 text-slate-700"
        }`}
    >
      {/* Row 1: icon + name + chevron */}
      <div className="flex items-center gap-1.5 min-w-0">
        {getNodeIcon(item.type)}
        <div className="flex flex-col flex-1 min-w-0 justify-center">
          <span className="truncate text-[11px] font-medium leading-snug">
            {highlightText(item.name, searchQuery)}
          </span>
          {/* `undefined` formatted with the browser's locale, so an English date
              landed in the Arabic panel and the bidi algorithm moved the day to
              the end of the line ("Oct 2026 at 13:03 15"). The app's own locale
              formats it, and `dir="auto"` isolates it either way. */}
          {(item.type === 'course' || item.type === 'lecture' || item.type === 'chapter') && createdAt && (
            <span dir="auto" className="text-[9.5px] text-slate-400 mt-0.5 truncate font-normal">
              {new Date(createdAt).toLocaleString(locale, {
                year: "numeric",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit"
              })}
            </span>
          )}
        </div>
        {isDraft && (
          <span className="flex-shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">{tx("Draft")}</span>
        )}
        {hiddenByParent && (
          <span className="flex-shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500" title={tx("Inside a draft folder")}>{tx("Hidden")}</span>
        )}
        {item.type === "chapter" && <LiveLessonTag chapter={(item.data as Chapter | undefined)?.attributes} />}
        {/* Status dot for courses */}
        {item.type === "course" && item.meta?.status && (
          <span
            className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${item.meta.status === "active" ? "bg-green-500" : "bg-gray-300"}`}
            title={item.meta.status}
          />
        )}
        {hasChildren && <ChevronRight className="w-3 h-3 text-slate-400 flex-shrink-0" />}
      </div>

      {/* Row 2: action buttons — each one only for those allowed to do it */}
      <div className={`flex items-center gap-0.5 ${changeable ? "" : "hidden"}`}>
        {renderAddButtons()}
        {renderCopyMove()}

        {/* Draft / active, for folders: the owner, or a supervisor given "hide and show folders" */}
        {isFolder && !isInstructor && folder?.id != null && can(user, "structure.hide") && (
          <ActionBtn
            onClick={toggleStatus}
            title={tx(isDraft ? "Make active (show to students)" : "Make draft (hide from students)")}
            className={isDraft ? "text-amber-600 hover:bg-amber-50" : "text-gray-400 hover:text-amber-600 hover:bg-amber-50"}
          >
            {isDraft ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          </ActionBtn>
        )}

        {/* Edit */}
        {(!isInstructor || ["course", "lecture", "chapter", "note"].includes(item.type)) && canTree(user, item.type, "edit") && (
        <ActionBtn onClick={() => onEdit(item)} title={tx("Edit")} className="text-gray-400 hover:text-orange-600 hover:bg-orange-50">
          <Edit className="w-3 h-3" />
        </ActionBtn>
        )}

        {/* Delete */}
        {(!isInstructor || ["lecture", "chapter", "note"].includes(item.type)) && canTree(user, item.type, "delete") && (
          <ActionBtn onClick={() => onDelete(item)} title={tx("Delete")} className="text-gray-400 hover:text-red-600 hover:bg-red-50">
            <Trash2 className="w-3 h-3" />
          </ActionBtn>
        )}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { ChevronDown, Copy } from "lucide-react";
import { CourseTreeSelect } from "@/src/components/admin/CourseTreeSelect";

interface CopyToLecturesProps {
  ar: boolean;
  value: string[];
  onChange: (ids: string[]) => void;
  courses: any[];
  lectures: any[];
  excludeIds: string[];
}

/** "Copy to" picker in the lesson form, closed by default so the form stays short. */
export function CopyToLectures({ ar, value, onChange, courses, lectures, excludeIds }: CopyToLecturesProps) {
  const [open, setOpen] = useState(false);
  const count = value.length;

  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
          <Copy className="w-4 h-4 text-blue-500" />
          {ar ? "نسخة في" : "Copy to"}
          {count > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-xs font-semibold">
              {ar ? `${count} محاضرة` : `${count} selected`}
            </span>
          )}
        </h4>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-gray-300 bg-white text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors"
        >
          {open ? (ar ? "إخفاء المحاضرات" : "Hide lectures") : (ar ? "اختيار المحاضرات" : "Choose lectures")}
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && (
        <CourseTreeSelect
          value={value}
          onMultiChange={onChange}
          multiple={true}
          label={ar ? "المحاضرات" : "Lectures"}
          coursesData={courses}
          lecturesData={lectures}
          selectLectures={true}
          inline={true}
          excludeIds={excludeIds}
        />
      )}
    </div>
  );
}

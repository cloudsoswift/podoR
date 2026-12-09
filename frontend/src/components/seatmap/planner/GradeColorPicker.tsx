"use client";

import { useEffect, useRef, useState } from "react";
import { GRADE_PALETTE } from "@/components/seatmap/core/gradeColors";

interface Props {
  value: string;
  onChange(color: string): void;
  label: string; // 견본 버튼의 접근 가능한 이름(예: "VIP 색")
}

/** 등급 색 고르기: 견본을 누르면 팔레트 10색 + 사용자 지정 색. 팔레트 색을 고르면 닫힌다. */
export default function GradeColorPicker({ value, onChange, label }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // 바깥을 누르거나 Esc 면 닫는다.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="block h-7 w-7 rounded-md border border-gray-300 shadow-sm"
        style={{ backgroundColor: value }}
      />
      {open && (
        <div className="absolute left-0 top-9 z-20 w-44 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
          <div className="grid grid-cols-5 gap-1.5">
            {GRADE_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
                className={`h-6 w-6 rounded-md ${
                  c.toLowerCase() === value.toLowerCase() ? "ring-2 ring-gray-800 ring-offset-1" : ""
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <label className="mt-2 flex items-center justify-between text-xs text-gray-500">
            사용자 지정
            <input
              type="color"
              aria-label="사용자 지정 색"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              className="h-6 w-10 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>
        </div>
      )}
    </div>
  );
}

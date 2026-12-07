"use client";

import { useEffect } from "react";

/** 성공 알림이 스스로 닫히기까지의 시간. 오류는 읽을 수 있게 닫을 때까지 남긴다. */
export const TOAST_SUCCESS_MS = 5000;

interface ToastProps {
  message: string;
  tone: "success" | "error";
  onClose: () => void;
}

/** 화면 오른쪽 아래에 뜨는 처리 결과 알림. */
export default function Toast({ message, tone, onClose }: ToastProps) {
  useEffect(() => {
    if (tone !== "success") return;
    const timer = setTimeout(onClose, TOAST_SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [message, tone, onClose]);

  const style =
    tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700";

  return (
    <div
      role={tone === "success" ? "status" : "alert"}
      className={`fixed bottom-6 right-6 z-50 flex max-w-md items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${style}`}
    >
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="알림 닫기"
        className="shrink-0 cursor-pointer leading-none opacity-60 hover:opacity-100"
      >
        ×
      </button>
    </div>
  );
}

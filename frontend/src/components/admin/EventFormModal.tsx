"use client";

import { FormEvent, useEffect, useState } from "react";
import { EventItem, EventUpdatePayload } from "@/lib/api/events";
import { errorDetail } from "@/lib/api/ticketing";

interface EventFormModalProps {
  open: boolean;
  event: EventItem | null; // null = 생성 모드
  onSubmit: (payload: EventUpdatePayload) => Promise<void>;
  onCancel: () => void;
  /** 공연장 검색 창 경로. HOST 화면은 /admin 에 들어갈 수 없어 따로 넘긴다. */
  venueSearchPath?: string;
}

// ISO -> datetime-local 입력값("YYYY-MM-DDTHH:mm")
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 예매 마감·취소 마감의 기본값: 공연 시작 30분 전. */
const DEFAULT_CLOSE_MINUTES_BEFORE = 30;

/** "YYYY-MM-DDTHH:mm" 의 N분 전(같은 형식). 비었거나 잘못된 값이면 "". */
function minutesBefore(local: string, minutes: number): string {
  const d = new Date(local);
  if (!local || Number.isNaN(d.getTime())) return "";
  d.setMinutes(d.getMinutes() - minutes);
  return toLocalInput(d.toISOString());
}

export default function EventFormModal({
  open,
  event,
  onSubmit,
  onCancel,
  venueSearchPath = "/admin/venues/search",
}: EventFormModalProps) {
  const isEdit = !!event;
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [eventType, setEventType] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [ticketingDate, setTicketingDate] = useState("");
  const [ticketingCloseDate, setTicketingCloseDate] = useState("");
  const [refundCloseDate, setRefundCloseDate] = useState("");
  const [venueSeq, setVenueSeq] = useState<number | "">("");
  const [venueName, setVenueName] = useState("");
  const [maxSeatsPerPerson, setMaxSeatsPerPerson] = useState<number>(4);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // 모달 open/대상 변경 시 폼 필드 초기화(의도된 패턴): 수정이면 기존 값, 생성이면 빈 폼
    setTitle(event?.title ?? "");
    setContent(event?.content ?? "");
    setEventType(event?.eventType ?? "");
    setEventDate(event ? toLocalInput(event.eventDate) : "");
    setTicketingDate(event ? toLocalInput(event.ticketingDate) : "");
    setTicketingCloseDate(event ? toLocalInput(event.ticketingCloseDate) : "");
    setRefundCloseDate(event ? toLocalInput(event.refundCloseDate) : "");
    setVenueSeq(event?.venueSeq ?? "");
    setVenueName(event?.venueName ?? "");
    setMaxSeatsPerPerson(event?.maxSeatsPerPerson ?? 4);
    setError(null);
  }, [open, event]);

  // 공연장 검색 새 창에서 선택 결과 수신
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin) return;
      const d = e.data;
      if (d && d.type === "venue-picked" && typeof d.seq === "number") {
        setVenueSeq(d.seq);
        setVenueName(typeof d.name === "string" ? d.name : "");
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (!open) return null;

  // 공연 일시를 바꿀 때마다 두 마감을 그 30분 전으로 다시 채운다(직접 고친 값도 덮어씀).
  const changeEventDate = (value: string) => {
    setEventDate(value);
    const close = minutesBefore(value, DEFAULT_CLOSE_MINUTES_BEFORE);
    if (!close) return;
    setTicketingCloseDate(close);
    setRefundCloseDate(close);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !title.trim() ||
      !eventType.trim() ||
      !eventDate ||
      !ticketingDate ||
      !ticketingCloseDate ||
      !refundCloseDate ||
      venueSeq === ""
    ) {
      setError("제목, 유형, 일시, 공연장은 필수입니다.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        title: title.trim(),
        content: content.trim() || null,
        eventType: eventType.trim(),
        eventDate,
        ticketingDate,
        ticketingCloseDate,
        refundCloseDate,
        venueSeq: Number(venueSeq),
        maxSeatsPerPerson,
      });
    } catch (err) {
      // 서버가 거절 사유를 보내면(예: 마감 시각 순서) 그대로 보여 준다.
      setError(errorDetail(err, "저장에 실패했습니다."));
    } finally {
      // 성공해도 모달은 언마운트되지 않고 숨겨질 뿐이므로 항상 되돌린다(안 하면 다시 열 때 "저장 중..." 에 멈춤)
      setSubmitting(false);
    }
  };

  const field = "w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-400";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-bold text-gray-900">{isEdit ? "이벤트 수정" : "이벤트 생성"}</h3>
        {isEdit && (
          <p className="mt-1 text-xs text-gray-400">
            주최자: {event.hostNickname} · 상태: {event.streamStatus ?? "-"}
          </p>
        )}
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-600">제목 *</label>
            <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-600">유형 *</label>
            <input className={field} value={eventType} onChange={(e) => setEventType(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-600">공연장 *</label>
            <div className="flex items-center gap-2">
              <span className={`${field} flex-1 ${venueSeq === "" ? "text-gray-400" : ""}`}>
                {venueSeq === "" ? "선택되지 않음" : venueName || `#${venueSeq}`}
              </span>
              <button
                type="button"
                onClick={() =>
                  window.open(venueSearchPath, "venue-search", "width=520,height=640")
                }
                className="shrink-0 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
              >
                검색
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-600">공연 일시 *</label>
              <input
                type="datetime-local"
                aria-label="공연 일시"
                className={field}
                value={eventDate}
                onChange={(e) => changeEventDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-600">티켓팅 일시 *</label>
              <input
                type="datetime-local"
                aria-label="티켓팅 일시"
                className={field}
                value={ticketingDate}
                onChange={(e) => setTicketingDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-600">예매 마감 *</label>
              <input
                type="datetime-local"
                aria-label="예매 마감"
                className={field}
                value={ticketingCloseDate}
                onChange={(e) => setTicketingCloseDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-600">취소 마감 *</label>
              <input
                type="datetime-local"
                aria-label="취소 마감"
                className={field}
                value={refundCloseDate}
                onChange={(e) => setRefundCloseDate(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-gray-400">
            공연 일시를 바꾸면 예매 마감·취소 마감이 공연 30분 전으로 다시 채워집니다.
          </p>
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-600">1인 최대 좌석수 (시리즈 기준)</label>
            <input
              type="number"
              min={1}
              className={field}
              value={maxSeatsPerPerson}
              onChange={(e) => setMaxSeatsPerPerson(Math.max(1, Number(e.target.value) || 1))}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-600">내용</label>
            <textarea
              className={`${field} h-28 resize-none`}
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "저장 중..." : "저장"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

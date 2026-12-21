"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import DataTable, { Column } from "@/components/admin/DataTable";
import Pagination from "@/components/admin/Pagination";
import SearchBar from "@/components/admin/SearchBar";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import EventFormModal from "@/components/admin/EventFormModal";
import { usePagedList } from "@/components/admin/usePagedList";
import {
  createEvent,
  deleteEvent,
  EventItem,
  EventUpdatePayload,
  listEvents,
  updateEvent,
} from "@/lib/api/events";
import { formatDateTime } from "@/lib/format";

const PAGE_SIZE = 10;

export default function AdminEventsPage() {
  const router = useRouter();
  // 서버 검색 (제목 부분일치)
  const [keyword, setKeyword] = useState("");
  const [keywordInput, setKeywordInput] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EventItem | null>(null); // null + formOpen = 생성
  const [target, setTarget] = useState<EventItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  // 삭제 실패는 표를 바꾸지 않고 표 위에 알린다(조회 오류와 구분)
  const [actionError, setActionError] = useState<string | null>(null);

  const { rows, page, setPage, totalPages, loading, error, reload } = usePagedList(
    (p) => listEvents({ page: p, size: PAGE_SIZE, keyword: keyword || undefined, sort: "createdDate,desc" }),
    { key: keyword, errorMessage: "이벤트 목록을 불러오지 못했습니다." },
  );

  // 삭제 실패 알림은 그 순간의 결과라, 다른 목록으로 옮기면 지운다.
  const handleSearch = () => {
    setActionError(null);
    setKeyword(keywordInput.trim());
  };
  const changePage = (p: number) => {
    setActionError(null);
    setPage(p);
  };

  const handleSubmit = async (payload: EventUpdatePayload) => {
    if (editing) {
      await updateEvent(editing.eventId, payload);
      setFormOpen(false);
      setEditing(null);
      setActionError(null);
      await reload();
    } else {
      // 생성 후 좌석 플랜 페이지로 이동(2스텝)
      const created = await createEvent(payload);
      setFormOpen(false);
      router.push(`/admin/events/${created.eventId}/seats`);
    }
  };

  const handleDelete = async () => {
    if (!target) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteEvent(target.eventId);
      setTarget(null);
      await reload();
    } catch {
      setActionError("삭제에 실패했습니다.");
      setTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const columns: Column<EventItem>[] = [
    { key: "title", header: "제목" },
    { key: "eventType", header: "유형" },
    { key: "venueName", header: "공연장" },
    { key: "hostNickname", header: "주최자" },
    { key: "eventDate", header: "공연일시", render: (e) => formatDateTime(e.eventDate) },
    {
      key: "streamStatus",
      header: "상태",
      render: (e) => e.streamStatus ?? "-",
    },
    {
      key: "actions",
      header: "",
      className: "w-48 text-right",
      render: (e) => (
        <div className="flex justify-end gap-3">
          <Link
            href={`/admin/events/${e.eventId}/seats`}
            className="text-sm font-medium text-emerald-600 hover:underline cursor-pointer"
          >
            좌석 편집
          </Link>
          <button
            onClick={() => {
              setEditing(e);
              setFormOpen(true);
            }}
            className="text-sm font-medium text-indigo-600 hover:underline cursor-pointer"
          >
            수정
          </button>
          <button
            onClick={() => setTarget(e)}
            className="text-sm font-medium text-red-600 hover:underline cursor-pointer"
          >
            삭제
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">이벤트 관리</h1>
        <div className="flex items-center gap-2">
          <SearchBar
            value={keywordInput}
            onChange={setKeywordInput}
            onSubmit={handleSearch}
            placeholder="제목 검색"
          />
          <button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer"
          >
            + 이벤트 생성
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{actionError}</div>
      )}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(e) => e.eventId}
        loading={loading}
        error={error}
        emptyMessage="이벤트가 없습니다."
      />

      <Pagination page={page} totalPages={totalPages} onChange={changePage} />

      <EventFormModal
        open={formOpen}
        event={editing}
        onSubmit={handleSubmit}
        onCancel={() => {
          setFormOpen(false);
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={!!target}
        title="이벤트 삭제"
        description={target ? `'${target.title}' 이벤트를 삭제하시겠습니까?` : ""}
        confirmText="삭제"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}

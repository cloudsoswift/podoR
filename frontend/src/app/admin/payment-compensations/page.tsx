"use client";

import { useCallback, useEffect, useState } from "react";
import DataTable, { Column } from "@/components/admin/DataTable";
import Pagination from "@/components/admin/Pagination";
import Toast from "@/components/admin/Toast";
import {
  CompensationStatus,
  listCompensations,
  PaymentCompensation,
  resolveCompensation,
  retryCompensation,
} from "@/lib/api/adminPaymentCompensations";
import { errorDetail } from "@/lib/api/ticketing";
import { formatDateTime } from "@/lib/format";

const PAGE_SIZE = 20;

type Filter = CompensationStatus | "ALL";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "UNRESOLVED", label: "미해결" },
  { value: "RETRYING", label: "재시도 중" },
  { value: "RESOLVED", label: "해결됨" },
  { value: "ALL", label: "전체" },
];

const STATUS_LABEL: Record<CompensationStatus, string> = {
  RETRYING: "재시도 중",
  UNRESOLVED: "미해결",
  RESOLVED: "해결됨",
};

const STATUS_STYLE: Record<CompensationStatus, string> = {
  RETRYING: "bg-amber-50 text-amber-700",
  UNRESOLVED: "bg-red-50 text-red-700",
  RESOLVED: "bg-gray-100 text-gray-600",
};

const RESOLUTION_LABEL: Record<string, string> = {
  AUTO_RETRY: "자동 재시도",
  ADMIN_RETRY: "관리자 재시도",
  ALREADY_CANCELED: "이미 취소됨",
  NOT_APPROVED: "승인 안 됨",
  MANUAL: "수동 처리",
  ORDER_PAID: "주문 결제 완료(환불 불필요)",
};

/**
 * 실패한 보상 취소(토스는 승인했는데 주문 확정이 실패해 돌려줘야 하는 결제) 목록.
 * 자동 재시도(5분 주기, 3회)로도 안 되면 "미해결"로 남아 여기서 재시도하거나 해결 처리한다.
 */
export default function PaymentCompensationsPage() {
  const [filter, setFilter] = useState<Filter>("UNRESOLVED");
  const [rows, setRows] = useState<PaymentCompensation[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** 재시도·해결 처리 결과. 필터·페이지를 바꾸거나 새로고침하면 지운다(지난 처리의 결과라서). */
  const [toast, setToast] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const [busySeq, setBusySeq] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listCompensations({ status: filter, page, size: PAGE_SIZE });
      setRows(data.content);
      setTotalPages(data.totalPages);
    } catch {
      setLoadError("목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [filter, page]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (seq: number, action: () => Promise<PaymentCompensation>) => {
    setBusySeq(seq);
    setToast(null);
    try {
      const result = await action();
      // 목록 필터에 따라 처리한 행이 사라질 수 있어(성공·실패 모두) 결과를 따로 알려 준다.
      setToast(
        result.status === "RESOLVED"
          ? { message: `해결됨 — ${RESOLUTION_LABEL[result.resolution ?? ""] ?? result.resolution}`, tone: "success" }
          : { message: `재시도에 실패했습니다 (${result.lastErrorCode}). 미해결로 남습니다.`, tone: "error" },
      );
    } catch (e) {
      setToast({ message: errorDetail(e, "처리하지 못했습니다."), tone: "error" });
    } finally {
      setBusySeq(null);
    }
    await load();
  };

  const handleRetry = (c: PaymentCompensation) => run(c.seq, () => retryCompensation(c.seq));

  const handleResolve = (c: PaymentCompensation) => {
    // 취소(null)면 아무것도 하지 않는다. 공백만 입력하면 메모 없이 처리.
    const input = window.prompt("처리 메모(선택)");
    if (input === null) return;
    const memo = input.trim() || null;
    return run(c.seq, () => resolveCompensation(c.seq, memo));
  };

  const columns: Column<PaymentCompensation>[] = [
    { key: "orderNumber", header: "주문번호" },
    { key: "amount", header: "금액", render: (c) => `${c.amount.toLocaleString("ko-KR")}원` },
    { key: "createdAt", header: "최초 실패", render: (c) => formatDateTime(c.createdAt) },
    {
      key: "status",
      header: "상태",
      render: (c) => (
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[c.status]}`}>
          {STATUS_LABEL[c.status]}
        </span>
      ),
    },
    {
      key: "reason",
      header: "사유",
      render: (c) =>
        c.status === "RESOLVED" ? (
          <span className="text-gray-500">
            {RESOLUTION_LABEL[c.resolution ?? ""] ?? c.resolution}
            {c.resolvedAt && ` · ${formatDateTime(c.resolvedAt)}`}
            {c.memo && ` · ${c.memo}`}
          </span>
        ) : (
          <span>
            <span className="font-mono text-xs">{c.lastErrorCode}</span>
            {c.lastErrorMessage && <span className="text-gray-500"> {c.lastErrorMessage}</span>}
          </span>
        ),
    },
    { key: "attempts", header: "시도", className: "w-14 text-right" },
    {
      key: "actions",
      header: "",
      className: "w-44 text-right whitespace-nowrap",
      render: (c) =>
        c.status === "RESOLVED" ? null : (
          <span className="space-x-3">
            <button
              onClick={() => handleRetry(c)}
              disabled={busySeq !== null}
              className="text-sm font-medium text-indigo-600 hover:underline disabled:opacity-50 cursor-pointer"
            >
              재시도
            </button>
            <button
              onClick={() => handleResolve(c)}
              disabled={busySeq !== null}
              className="text-sm font-medium text-gray-600 hover:underline disabled:opacity-50 cursor-pointer"
            >
              해결 처리
            </button>
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">결제 실패 처리</h1>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              setToast(null);
              load();
            }}
            disabled={loading}
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
          >
            새로고침
          </button>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            상태
            <select
              value={filter}
              onChange={(e) => {
                setToast(null);
                setPage(0);
                setFilter(e.target.value as Filter);
              }}
              className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm"
            >
              {FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <p className="text-sm text-gray-500">
        토스 승인 뒤 주문 확정이 실패해 결제를 돌려줘야 하는데, 취소 요청마저 실패한 건입니다. 자동 재시도(5분 간격 3회)로도
        안 되면 미해결로 남습니다. 토스 상점관리자에서 직접 환불했다면 &lsquo;해결 처리&rsquo;를 누르세요.
      </p>

      {toast && <Toast message={toast.message} tone={toast.tone} onClose={closeToast} />}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(c) => c.seq}
        loading={loading}
        error={loadError}
        emptyMessage="처리할 항목이 없습니다."
      />

      <Pagination
        page={page}
        totalPages={totalPages}
        onChange={(p) => {
          setToast(null);
          setPage(p);
        }}
      />
    </div>
  );
}

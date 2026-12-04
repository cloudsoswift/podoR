"use client";

import { useEffect, useState } from "react";
import StatCard from "@/components/admin/StatCard";
import { listUsers } from "@/lib/api/adminUsers";
import { listVenues } from "@/lib/api/venues";
import { listEvents } from "@/lib/api/events";
import { listCompensations } from "@/lib/api/adminPaymentCompensations";

interface Counts {
  users: number;
  venues: number;
  events: number;
  /** 관리자 처리가 필요한 결제 실패(보상 취소 실패) 건수 */
  unresolvedCompensations: number;
}

export default function AdminOverviewPage() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        // size=1 로 호출해 totalElements 만 사용
        const [u, v, e, c] = await Promise.all([
          listUsers({ page: 0, size: 1 }),
          listVenues({ page: 0, size: 1 }),
          listEvents({ page: 0, size: 1 }),
          listCompensations({ status: "UNRESOLVED", page: 0, size: 1 }),
        ]);
        if (!active) return;
        setCounts({
          users: u.totalElements,
          venues: v.totalElements,
          events: e.totalElements,
          unresolvedCompensations: c.totalElements,
        });
      } catch {
        if (active) setError("통계를 불러오지 못했습니다.");
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">개요</h1>
      {error && <p className="text-sm text-red-500">{error}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatCard label="전체 사용자" value={counts?.users ?? "—"} href="/admin/users" />
        <StatCard label="전체 공연장" value={counts?.venues ?? "—"} href="/admin/venues" />
        <StatCard label="전체 이벤트" value={counts?.events ?? "—"} href="/admin/events" />
        <StatCard
          label="미해결 결제 실패"
          value={counts?.unresolvedCompensations ?? "—"}
          href="/admin/payment-compensations"
          alert={!!counts && counts.unresolvedCompensations > 0}
        />
      </div>
    </div>
  );
}

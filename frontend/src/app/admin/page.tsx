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
}

export default function AdminOverviewPage() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 관리자 처리가 필요한 결제 실패(보상 취소 실패) 건수. 따로 불러와 실패해도 다른 통계는 보인다. */
  const [unresolved, setUnresolved] = useState<number | null>(null);
  const [unresolvedError, setUnresolvedError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        // size=1 로 호출해 totalElements 만 사용
        const [u, v, e] = await Promise.all([
          listUsers({ page: 0, size: 1 }),
          listVenues({ page: 0, size: 1 }),
          listEvents({ page: 0, size: 1 }),
        ]);
        if (!active) return;
        setCounts({ users: u.totalElements, venues: v.totalElements, events: e.totalElements });
      } catch {
        if (active) setError("통계를 불러오지 못했습니다.");
      }
    }
    async function loadUnresolved() {
      try {
        const c = await listCompensations({ status: "UNRESOLVED", page: 0, size: 1 });
        if (active) setUnresolved(c.totalElements);
      } catch {
        if (active) setUnresolvedError("결제 실패 건수를 불러오지 못했습니다.");
      }
    }
    load();
    loadUnresolved();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">개요</h1>
      {error && <p className="text-sm text-red-500">{error}</p>}
      {unresolvedError && <p className="text-sm text-red-500">{unresolvedError}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatCard label="전체 사용자" value={counts?.users ?? "—"} href="/admin/users" />
        <StatCard label="전체 공연장" value={counts?.venues ?? "—"} href="/admin/venues" />
        <StatCard label="전체 이벤트" value={counts?.events ?? "—"} href="/admin/events" />
        <StatCard
          label="미해결 결제 실패"
          value={unresolved ?? "—"}
          href="/admin/payment-compensations"
          alert={unresolved !== null && unresolved > 0}
        />
      </div>
    </div>
  );
}

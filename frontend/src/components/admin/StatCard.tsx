"use client";

import Link from "next/link";

interface StatCardProps {
  label: string;
  value: number | string;
  href?: string;
  /** 주의가 필요한 값(예: 미해결 건수가 0 이 아님)이면 빨갛게 강조한다. */
  alert?: boolean;
}

export default function StatCard({ label, value, href, alert }: StatCardProps) {
  const card = (
    <div
      className={`rounded-2xl border bg-white p-6 shadow-sm transition-shadow hover:shadow-md ${
        alert ? "border-red-200" : "border-gray-200"
      }`}
    >
      <p className="text-sm font-medium text-gray-500">{label}</p>
      <p className={`mt-2 text-3xl font-bold ${alert ? "text-red-600" : "text-gray-900"}`}>{value}</p>
    </div>
  );

  return href ? <Link href={href}>{card}</Link> : card;
}

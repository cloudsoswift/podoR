import { SeatViewGrade } from "@/lib/api/seatview";

interface Props {
  grades: SeatViewGrade[]; // 표시 순서
  remaining: Map<string, number>; // 등급 이름 → 예매 가능(판매·선점 제외) 좌석 수
  total: Map<string, number>; // 등급 이름 → 판매 좌석 수
}

/** 섹션 맵의 등급 안내: 색 점 · 이름 · 가격 · 잔여. 좌석이 없는 등급은 숨긴다. */
export default function GradePanel({ grades, remaining, total }: Props) {
  const shown = grades.filter((g) => (total.get(g.name) ?? 0) > 0);
  if (shown.length === 0) return null;
  return (
    <section
      aria-label="등급"
      className="w-44 rounded-lg border border-gray-200 bg-white/95 p-2 shadow-sm backdrop-blur"
    >
      <ul className="space-y-1">
        {shown.map((g) => (
          <li key={g.name} className="flex items-center gap-2 text-xs">
            <span
              data-grade-dot={g.name}
              aria-hidden
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: g.color }}
            />
            <span className="truncate font-medium text-gray-800">{g.name}</span>
            <span className="ml-auto shrink-0 text-gray-500">{g.price.toLocaleString()}원</span>
            <span className="shrink-0 text-gray-400">잔여 {remaining.get(g.name) ?? 0}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

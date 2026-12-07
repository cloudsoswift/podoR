import { useState } from "react";
import { LayoutProblem } from "@/components/seatmap/core/layoutValidation";
import { PROBLEM_COLORS, PROBLEM_FILLED } from "@/components/seatmap/core/problemColors";

/**
 * 저장을 막는 사유를 캔버스 왼쪽 위에 띄우는 패널. 캔버스 위에 겹쳐 그려 레이아웃을 밀지 않는다.
 * 점 색은 캔버스의 좌석·섹션 표시와 같다(채움 사유는 채운 점, 나머지는 테두리 점).
 */
export default function LayoutProblemsPanel({ problems }: { problems: LayoutProblem[] }) {
  const [collapsed, setCollapsed] = useState(false);
  if (problems.length === 0) return null;

  return (
    <div className="absolute left-3 top-3 z-10 max-w-xs rounded-lg border border-gray-200 bg-white/95 text-xs shadow-sm backdrop-blur">
      <div className="flex items-center justify-between gap-3 px-3 py-1.5">
        <span className="font-semibold text-gray-700">저장 불가 {problems.length}건</span>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="text-gray-500 hover:text-gray-700"
        >
          {collapsed ? "펼치기" : "접기"}
        </button>
      </div>
      {!collapsed && (
        <ul className="max-h-48 space-y-1 overflow-y-auto border-t border-gray-100 px-3 py-2 text-gray-700">
          {problems.map((p) => {
            const color = PROBLEM_COLORS[p.kind];
            return (
              <li key={`${p.kind}:${p.message}`} className="flex items-center gap-2">
                <span
                  data-kind={p.kind}
                  aria-hidden
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border-2"
                  style={{ borderColor: color, backgroundColor: PROBLEM_FILLED.has(p.kind) ? color : "transparent" }}
                />
                {p.message}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

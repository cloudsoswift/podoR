"use client";

import MapCanvas from "@/components/seatmap/core/MapCanvas";
import SectionShape from "@/components/seatmap/core/SectionShape";
import { usePanZoom } from "@/components/seatmap/core/usePanZoom";
import { Section } from "@/components/seatmap/core/types";
import { useClickOrPan } from "@/components/seatmap/core/useClickOrPan";
import { MIXED_SECTION_COLOR, sectionColor } from "@/components/seatmap/core/gradeColors";
import { SeatViewGrade } from "@/lib/api/seatview";
import GradePanel from "./GradePanel";

interface Props {
  sections: Section[];
  // 섹션 이름 → 좌석 집계.
  stats: Map<string, { total: number; available: number }>;
  onSelect(sectionName: string): void;
  grades: SeatViewGrade[];
  // 섹션 이름 → 그 섹션 좌석의 등급 이름들(등급표 순서)
  sectionGrades: Map<string, string[]>;
  // 등급 이름 → 예매 가능 좌석 수 / 판매 좌석 수
  gradeRemaining: Map<string, number>;
  gradeTotal: Map<string, number>;
}

/** 1단계: 에디터에서 배치한 섹션 도형 그대로의 섹션 맵 + 우측 상단 섹션 목록. */
export default function SectionMapView({
  sections,
  stats,
  onSelect,
  grades,
  sectionGrades,
  gradeRemaining,
  gradeTotal,
}: Props) {
  const pz = usePanZoom();
  const { svgProps, guardClick } = useClickOrPan(pz);

  const statOf = (name: string) => stats.get(name) ?? { total: 0, available: 0 };
  // 매진이거나 판매 좌석이 없는 섹션은 흐리게(진입은 가능).
  const isDimmed = (name: string) => statOf(name).available === 0;
  const colorByGrade = new Map(grades.map((g) => [g.name, g.color]));
  const gradesOf = (name: string) => sectionGrades.get(name) ?? [];
  // 섹션 색은 등급으로 정한다: 한 등급=그 색, 여럿=혼합색. 등급 정보가 없으면(옛 응답) 혼합색.
  const colorOf = (name: string) =>
    grades.length === 0 ? MIXED_SECTION_COLOR : sectionColor(gradesOf(name), (g) => colorByGrade.get(g));

  const panel = (
    <div className="absolute right-3 top-3 flex max-h-[calc(100%-1.5rem)] flex-col gap-2">
    <div className="w-44 shrink overflow-y-auto rounded-lg border border-gray-200 bg-white/95 p-1 shadow-sm backdrop-blur">
      {sections.map((sec) => {
        const st = statOf(sec.name);
        const dimmed = isDimmed(sec.name);
        return (
          <button
            key={sec.id}
            type="button"
            onClick={() => onSelect(sec.name)}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-gray-50"
          >
            <span className="flex min-w-0 items-center gap-1">
              <span
                className="truncate font-medium"
                style={{ color: dimmed ? "#9ca3af" : colorOf(sec.name) }}
              >
                {sec.name}
              </span>
              {gradesOf(sec.name).length > 1 &&
                gradesOf(sec.name).map((g) => (
                  <span
                    key={g}
                    data-grade-dot={g}
                    aria-hidden
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: colorByGrade.get(g) ?? MIXED_SECTION_COLOR, opacity: dimmed ? 0.4 : 1 }}
                  />
                ))}
            </span>
            <span className={`shrink-0 text-xs ${dimmed ? "text-gray-400" : "text-gray-500"}`}>
              잔여 {st.available}/{st.total}
            </span>
          </button>
        );
      })}
    </div>
    <GradePanel grades={grades} remaining={gradeRemaining} total={gradeTotal} />
    </div>
  );

  return (
    <MapCanvas
      pz={pz}
      cursor={pz.panning ? "grabbing" : "grab"}
      svgProps={svgProps}
      overlay={panel}
    >
      {sections.map((sec) => (
        <SectionShape
          key={sec.id}
          section={{ ...sec, color: colorOf(sec.name) }}
          selected={false}
          bodyInteractive
          editable={false}
          scale={1 / pz.view.z}
          bodyCursor="pointer"
          dimmed={isDimmed(sec.name)}
          onSectionClick={guardClick(() => onSelect(sec.name))}
        />
      ))}
    </MapCanvas>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import MapCanvas from "@/components/seatmap/core/MapCanvas";
import SectionOutline from "@/components/seatmap/core/SectionOutline";
import { getVenueLayout, parseSeatmapDoc } from "@/components/seatmap/core/seatmapApi";
import { rowSeats, seatKey } from "@/components/seatmap/core/rowGeometry";
import { Section } from "@/components/seatmap/core/types";
import { SeatRow } from "@/components/seatmap/core/seatTypes";
import { usePanZoom } from "@/components/seatmap/core/usePanZoom";
import { UNSOLD_COLOR, nextGradeColor, sectionColor } from "@/components/seatmap/core/gradeColors";
import { SeatPlanResponse, bookedSeatsOf, saveSeatPlan } from "@/lib/api/seatPlan";
import { errorDetail } from "@/lib/api/ticketing";
import GradeColorPicker from "./GradeColorPicker";
import {
  Assignments,
  GradeDraft,
  countUnnamedGradeSeats,
  dropGrade,
  paint,
  restoreAssignments,
  sectionValue,
  seatKeyOf,
  toDrafts,
  toPayload,
} from "./planSeats";
import { usePlanSelection } from "./usePlanSelection";

interface Props {
  eventId: string;
  venueSeq: number;
  initialPlan: SeatPlanResponse;
}

interface SeatInfo {
  id: string; // 렌더 키(섹션 id + 줄 안 좌석 키)
  key: string; // 백엔드와 같은 (섹션 이름, 줄 이름, 번호) 좌석 키. 번호 없는 좌석은 렌더 키
  x: number;
  y: number;
  r: number;
  sectionId: string;
  section: string;
  row: string;
  number: number | null; // 건너뛰기로 번호가 없는 좌석은 null(백엔드 좌석 없음)
  available: boolean;
  selectable: boolean; // 사용 가능하고 번호가 있는 좌석만 판매 대상
}

const SELECTED_STROKE = "#1e1b4b";

export default function EventSeatPlanEditor({ eventId, venueSeq, initialPlan }: Props) {
  const router = useRouter();
  const [sections, setSections] = useState<Section[]>([]);
  const [rowsBySection, setRowsBySection] = useState<Record<string, SeatRow[]>>({});
  const [drafts, setDrafts] = useState<GradeDraft[]>(() => toDrafts(initialPlan.grades));
  const [assign, setAssign] = useState<Assignments>(() =>
    restoreAssignments(initialPlan.seats, toDrafts(initialPlan.grades)),
  );
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newId = useRef(0);

  useEffect(() => {
    let active = true;
    getVenueLayout(venueSeq).then((json) => {
      if (!active) return;
      const doc = parseSeatmapDoc(json);
      setSections(doc.sections);
      setRowsBySection(doc.rowsBySection);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [venueSeq]);

  const seatInfos = useMemo<SeatInfo[]>(
    () =>
      sections.flatMap((sec) =>
        (rowsBySection[sec.id] ?? []).flatMap((row) =>
          rowSeats(row).map((s) => {
            const rowName = row.name.trim(); // 저장 시와 같은 이름
            const id = `${sec.id}:${seatKey(s.rowId, s.index)}`;
            const selectable = s.available && s.number !== null;
            return {
              id,
              key: selectable ? seatKeyOf(sec.name, rowName, s.number!) : id,
              x: s.x,
              y: s.y,
              r: s.r,
              sectionId: sec.id,
              section: sec.name,
              row: rowName,
              number: s.number,
              available: s.available,
              selectable,
            };
          }),
        ),
      ),
    [sections, rowsBySection],
  );

  // 섹션 id → 판매 대상 좌석 키
  const keysBySection = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const si of seatInfos) {
      if (!si.selectable) continue;
      const list = m.get(si.sectionId) ?? [];
      list.push(si.key);
      m.set(si.sectionId, list);
    }
    return m;
  }, [seatInfos]);

  const draftByKey = useMemo(() => new Map(drafts.map((d) => [d.key, d])), [drafts]);
  const colorOfGrade = (gradeKey: string) => draftByKey.get(gradeKey)?.color;

  // 캔버스는 로딩 중에도 마운트해 둔다(usePanZoom 의 휠 리스너가 마운트 시 붙는다).
  const pz = usePanZoom();
  const selection = usePlanSelection(pz, seatInfos);
  const { selected } = selection;

  const addGrade = () =>
    setDrafts((ds) => [
      ...ds,
      { key: `n${++newId.current}`, seq: null, name: "", price: 0, color: nextGradeColor(ds.map((d) => d.color)) },
    ]);
  const removeGrade = (key: string) => {
    setDrafts((ds) => ds.filter((d) => d.key !== key));
    setAssign((a) => dropGrade(a, key));
  };
  const patchGrade = (key: string, patch: Partial<GradeDraft>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const paintSection = (sectionId: string, gradeKey: string | null) =>
    setAssign((a) => paint(a, keysBySection.get(sectionId) ?? [], gradeKey));
  const paintSelected = (gradeKey: string | null) => setAssign((a) => paint(a, selected, gradeKey));

  const seatFill = (si: SeatInfo): string => {
    if (!si.selectable) return UNSOLD_COLOR;
    const g = assign.get(si.key);
    return (g && colorOfGrade(g)) || UNSOLD_COLOR;
  };

  async function handleSave() {
    const unnamedSeats = countUnnamedGradeSeats(drafts, assign);
    if (unnamedSeats > 0) {
      setError(
        `이름 없는 등급이 좌석 ${unnamedSeats}석에 지정되어 있습니다. 등급명을 입력하거나 등급을 삭제해 주세요.`,
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveSeatPlan(eventId, toPayload(drafts, assign));
      router.push("/admin/events");
    } catch (e) {
      const reason = errorDetail(e, "저장에 실패했습니다.");
      // 예매된 좌석 때문에 막혔으면 그 좌석을 골라 두어 등급을 바로 다시 칠할 수 있게 한다.
      const booked = new Set(bookedSeatsOf(e).map((s) => seatKeyOf(s.section, s.rowNumber, s.seatNumber)));
      const onMap = seatInfos.filter((si) => si.selectable && booked.has(si.key)).map((si) => si.key);
      if (onMap.length > 0) {
        selection.select(onMap);
        setError(`${reason} 지도에 선택해 두었으니 등급을 다시 지정해 주세요.`);
      } else {
        setError(reason);
      }
      setSaving(false);
    }
  }

  const field = "w-full min-w-0 rounded border border-gray-300 px-2 py-1 text-sm";
  const gradeLabel = (d: GradeDraft) => d.name.trim() || "이름 없는 등급";

  return (
    <div className="flex h-full">
      <div className="min-w-0 flex-1 p-4">
        <div className="h-full overflow-hidden rounded-xl border border-gray-200">
          <MapCanvas
            pz={pz}
            cursor={pz.panning ? "grabbing" : "default"}
            svgProps={selection.svgHandlers}
            overlay={
              !loaded && (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500">
                  좌석맵 불러오는 중…
                </div>
              )
            }
          >
            {sections.map((sec) => {
              const graded = (keysBySection.get(sec.id) ?? []).flatMap((k) => {
                const g = assign.get(k);
                return g && draftByKey.has(g) ? [g] : [];
              });
              return <SectionOutline key={sec.id} section={{ ...sec, color: sectionColor(graded, colorOfGrade) }} />;
            })}
            {seatInfos.map((si) => {
              if (!si.available) return null; // 사용 안 함 좌석은 빈 자리
              const r = si.r;
              const isSelected = selected.has(si.key);
              const label = `${si.section} ${si.row}열 ${si.number}번`;
              return (
                <circle
                  key={si.id}
                  cx={si.x}
                  cy={si.y}
                  r={r}
                  fill={seatFill(si)}
                  stroke={isSelected ? SELECTED_STROKE : "#ffffff"}
                  strokeWidth={isSelected ? r * 0.45 : r * 0.16}
                  data-plan-seat={si.selectable ? si.key : undefined}
                  role={si.selectable ? "button" : undefined}
                  aria-label={si.selectable ? label : undefined}
                  aria-pressed={si.selectable ? isSelected : undefined}
                  tabIndex={si.selectable ? 0 : undefined}
                  onKeyDown={
                    si.selectable
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            selection.toggle(si.key);
                          }
                        }
                      : undefined
                  }
                  style={{ cursor: si.selectable ? "pointer" : undefined }}
                >
                  {si.number !== null && <title>{label}</title>}
                </circle>
              );
            })}
            {selection.marquee && (
              <rect
                x={selection.marquee.x}
                y={selection.marquee.y}
                width={selection.marquee.w}
                height={selection.marquee.h}
                fill="#6366f1"
                fillOpacity={0.08}
                stroke="#6366f1"
                strokeDasharray="4 3"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                style={{ pointerEvents: "none" }}
              />
            )}
          </MapCanvas>
        </div>
      </div>

      <aside className="w-80 shrink-0 overflow-y-auto border-l border-gray-200 bg-gray-50 p-4">
        <h3 className="text-sm font-bold text-gray-800">등급표</h3>
        <div className="mt-2 space-y-2">
          {drafts.map((d) => (
            <div key={d.key} className="flex items-center gap-2">
              <GradeColorPicker
                value={d.color}
                onChange={(color) => patchGrade(d.key, { color })}
                label={`${gradeLabel(d)} 색`}
              />
              <input
                className={field}
                placeholder="등급명 (예: VIP)"
                maxLength={10}
                value={d.name}
                onChange={(e) => patchGrade(d.key, { name: e.target.value })}
              />
              <input
                type="text"
                inputMode="numeric"
                className={field}
                placeholder="가격"
                value={d.price ? d.price.toLocaleString() : ""}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^0-9]/g, "");
                  patchGrade(d.key, { price: digits ? Number(digits) : 0 });
                }}
              />
              <button
                type="button"
                aria-label={`${gradeLabel(d)} 삭제`}
                onClick={() => removeGrade(d.key)}
                className="shrink-0 text-sm text-red-500 hover:underline"
              >
                삭제
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={addGrade}
          className="mt-2 rounded bg-gray-200 px-3 py-1 text-sm font-medium text-gray-700 hover:bg-gray-300"
        >
          + 등급 추가
        </button>

        {selected.size > 0 && (
          <div
            role="group"
            aria-label="선택 좌석 등급"
            className="mt-6 rounded-lg border border-indigo-200 bg-white p-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-gray-800">선택 {selected.size}석</span>
              <button type="button" onClick={selection.clear} className="text-xs text-gray-500 hover:underline">
                선택 해제
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {drafts.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => paintSelected(d.key)}
                  className="flex items-center gap-1.5 rounded-md border border-gray-200 px-2 py-1 text-sm hover:bg-gray-50"
                >
                  <span aria-hidden className="h-3 w-3 rounded-full" style={{ backgroundColor: d.color }} />
                  {gradeLabel(d)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => paintSelected(null)}
                className="flex items-center gap-1.5 rounded-md border border-gray-200 px-2 py-1 text-sm hover:bg-gray-50"
              >
                <span aria-hidden className="h-3 w-3 rounded-full" style={{ backgroundColor: UNSOLD_COLOR }} />
                미판매
              </button>
            </div>
          </div>
        )}

        <h3 className="mt-6 text-sm font-bold text-gray-800">섹션별 등급</h3>
        <div className="mt-2 space-y-2">
          {sections.map((sec) => {
            const value = sectionValue(assign, keysBySection.get(sec.id) ?? []);
            return (
              <div key={sec.id} className="flex items-center justify-between gap-2">
                <span className="truncate text-sm text-gray-600">{sec.name}</span>
                <select
                  aria-label={`${sec.name} 등급`}
                  className="rounded border border-gray-300 px-2 py-1 text-sm"
                  value={value ?? ""}
                  onChange={(e) => paintSection(sec.id, e.target.value || null)}
                >
                  {value === "mixed" && (
                    <option value="mixed" disabled>
                      혼합
                    </option>
                  )}
                  <option value="">미판매</option>
                  {drafts.map((d) => (
                    <option key={d.key} value={d.key}>
                      {gradeLabel(d)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>

        <p className="mt-4 text-xs text-gray-400">
          빈 곳을 드래그해 좌석을 고르고(Shift: 추가), 좌석 클릭으로 한 석, Shift+클릭으로 추가·해제. 고른 좌석은
          위 등급 버튼으로 칠합니다. 섹션 드롭다운은 섹션 전체를 한 번에 칠합니다. 가운데 버튼 드래그로 화면 이동, 휠로
          확대·축소, Esc 로 선택 해제.
        </p>

        {error && <p className="mt-3 text-sm text-red-500">{error}</p>}

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="mt-4 w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {saving ? "저장 중…" : "저장"}
        </button>
      </aside>
    </div>
  );
}

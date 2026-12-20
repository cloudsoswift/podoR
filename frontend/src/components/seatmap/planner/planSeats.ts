// 플래너의 좌석별 등급 상태(순수 함수). 좌석 배정은 "좌석 키 → 등급 key" Map.
// 등급 key 는 화면 안 정체성이라 이름을 바꿔도 배정이 그대로 따라간다.
import type { GradeItem, PlanSeat, SeatPlanPayload } from "@/lib/api/seatPlan";

export interface GradeDraft {
  key: string; // 기존 등급 "g"+seq, 새 등급은 생성 id
  seq: number | null;
  name: string;
  price: number;
  color: string;
}

export type Assignments = Map<string, string>;

export function seatKeyOf(section: string, row: string, num: number): string {
  return `${section}|${row}|${num}`;
}

/** seatKeyOf 의 역. 섹션 이름에 | 가 있어도 되도록 오른쪽부터 자른다. */
function parseSeatKey(key: string): { section: string; rowNumber: string; seatNumber: number } {
  const numAt = key.lastIndexOf("|");
  const rowAt = key.lastIndexOf("|", numAt - 1);
  return {
    section: key.slice(0, rowAt),
    rowNumber: key.slice(rowAt + 1, numAt),
    seatNumber: Number(key.slice(numAt + 1)),
  };
}

export function toDrafts(grades: GradeItem[]): GradeDraft[] {
  return grades.map((g) => ({ key: `g${g.seq}`, seq: g.seq, name: g.name, price: g.price, color: g.color }));
}

export function restoreAssignments(seats: PlanSeat[], drafts: GradeDraft[]): Assignments {
  const keyByName = new Map(drafts.map((d) => [d.name, d.key]));
  const out: Assignments = new Map();
  for (const s of seats) {
    const gradeKey = keyByName.get(s.grade);
    if (gradeKey) out.set(seatKeyOf(s.section, s.rowNumber, s.seatNumber), gradeKey);
  }
  return out;
}

/** 고른 좌석에 등급을 칠한다. null 이면 미판매(배정 삭제). 새 Map 을 돌려준다. */
export function paint(assign: Assignments, seatKeys: Iterable<string>, gradeKey: string | null): Assignments {
  const out = new Map(assign);
  for (const k of seatKeys) {
    if (gradeKey === null) out.delete(k);
    else out.set(k, gradeKey);
  }
  return out;
}

/** 등급을 지울 때 그 등급 좌석을 미판매로. */
export function dropGrade(assign: Assignments, gradeKey: string): Assignments {
  const out: Assignments = new Map();
  for (const [k, g] of assign) if (g !== gradeKey) out.set(k, g);
  return out;
}

/** 섹션 좌석들의 상태: 모두 같은 등급이면 그 key, 모두 미판매면 null, 그 밖은 "mixed". */
export function sectionValue(assign: Assignments, sectionSeatKeys: string[]): string | null | "mixed" {
  let value: string | null | undefined;
  for (const k of sectionSeatKeys) {
    const g = assign.get(k) ?? null;
    if (value === undefined) value = g;
    else if (value !== g) return "mixed";
  }
  return value ?? null;
}

/** 이름이 빈(공백뿐 포함) 등급에 칠해진 좌석 수. toPayload 가 조용히 빼 버리므로 저장 전에 검사한다. */
export function countUnnamedGradeSeats(drafts: GradeDraft[], assign: Assignments): number {
  const unnamed = new Set(drafts.filter((d) => !d.name.trim()).map((d) => d.key));
  return [...assign.values()].filter((g) => unnamed.has(g)).length;
}

/** 저장 요청. 이름은 trim, 이름이 빈 등급은 빼고 그 좌석도 뺀다. 좌석 grade 는 등급 이름. */
export function toPayload(drafts: GradeDraft[], assign: Assignments): SeatPlanPayload {
  const nameByKey = new Map<string, string>();
  const grades: GradeItem[] = [];
  for (const d of drafts) {
    const name = d.name.trim();
    if (!name) continue;
    nameByKey.set(d.key, name);
    grades.push({ seq: d.seq, name, price: d.price, color: d.color });
  }
  const seats: PlanSeat[] = [];
  for (const [k, g] of assign) {
    const name = nameByKey.get(g);
    if (name) seats.push({ ...parseSeatKey(k), grade: name });
  }
  return { grades, seats };
}

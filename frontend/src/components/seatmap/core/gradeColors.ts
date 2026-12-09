// 좌석 등급 색 — 플래너(등급 칠하기)와 예매 화면(범례·좌석 색)이 함께 쓴다.

/** 새 등급에 차례로 주는 기본 색. 서로 잘 구분되고 흰 글씨가 읽히는 진한 색들. */
export const GRADE_PALETTE: readonly string[] = [
  "#e11d48", "#7c3aed", "#0284c7", "#059669", "#ea580c",
  "#db2777", "#0d9488", "#65a30d", "#c026d3", "#92400e",
];

/** 한 섹션에 등급이 여럿 섞였을 때 섹션 색. */
export const MIXED_SECTION_COLOR = "#64748b";

/** 판매하지 않는 좌석·섹션 색. */
export const UNSOLD_COLOR = "#d1d5db";

/** 아직 안 쓴 첫 팔레트 색(대소문자 무시). 다 썼으면 첫 색. */
export function nextGradeColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return GRADE_PALETTE.find((c) => !taken.has(c)) ?? GRADE_PALETTE[0];
}

/** 섹션 안 좌석들의 등급 이름으로 섹션 색을 정한다: 없음=미판매, 하나=그 등급 색, 여럿=혼합. */
export function sectionColor(
  gradeNames: Iterable<string>,
  colorOf: (name: string) => string | undefined,
): string {
  const names = new Set(gradeNames);
  if (names.size === 0) return UNSOLD_COLOR;
  if (names.size > 1) return MIXED_SECTION_COLOR;
  const [only] = names;
  return colorOf(only) ?? MIXED_SECTION_COLOR;
}

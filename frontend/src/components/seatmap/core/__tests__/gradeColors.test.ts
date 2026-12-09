import { GRADE_PALETTE, MIXED_SECTION_COLOR, UNSOLD_COLOR, nextGradeColor, sectionColor } from "../gradeColors";

test("nextGradeColor 는 안 쓴 첫 팔레트 색을, 다 쓰면 첫 색을 준다", () => {
  expect(nextGradeColor([])).toBe("#e11d48");
  expect(nextGradeColor(["#E11D48"])).toBe("#7c3aed");
  expect(nextGradeColor([...GRADE_PALETTE])).toBe("#e11d48");
});

test("sectionColor: 등급 없음=미판매색, 한 등급=그 색, 둘 이상=혼합색", () => {
  const colors: Record<string, string> = { VIP: "#e11d48", R: "#7c3aed" };
  const colorOf = (n: string) => colors[n];
  expect(sectionColor([], colorOf)).toBe(UNSOLD_COLOR);
  expect(sectionColor(["VIP", "VIP"], colorOf)).toBe("#e11d48");
  expect(sectionColor(["VIP", "R"], colorOf)).toBe(MIXED_SECTION_COLOR);
  expect(sectionColor(["모름"], colorOf)).toBe(MIXED_SECTION_COLOR);
});

test("팔레트는 10색, 정해진 순서다", () => {
  expect(GRADE_PALETTE).toEqual([
    "#e11d48", "#7c3aed", "#0284c7", "#059669", "#ea580c",
    "#db2777", "#0d9488", "#65a30d", "#c026d3", "#92400e",
  ]);
});

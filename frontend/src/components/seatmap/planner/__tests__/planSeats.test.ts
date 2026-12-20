import {
  countUnnamedGradeSeats, dropGrade, paint, restoreAssignments, sectionValue, seatKeyOf, toDrafts, toPayload, type GradeDraft,
} from "../planSeats";

const grades = [
  { seq: 1, name: "VIP", price: 150000, color: "#e11d48" },
  { seq: 2, name: "R", price: 110000, color: "#7c3aed" },
];
const A1 = seatKeyOf("A", "1", 1);
const A2 = seatKeyOf("A", "1", 2);
const A3 = seatKeyOf("A", "1", 3);

test("toDrafts 는 기존 등급 key 를 g+seq 로 만든다", () => {
  expect(toDrafts(grades).map((d) => d.key)).toEqual(["g1", "g2"]);
});

test("restoreAssignments 는 좌석을 등급 key 로 복원하고 모르는 등급 좌석은 버린다", () => {
  const assign = restoreAssignments(
    [
      { section: "A", rowNumber: "1", seatNumber: 1, grade: "VIP" },
      { section: "A", rowNumber: "1", seatNumber: 2, grade: "R" },
      { section: "A", rowNumber: "1", seatNumber: 3, grade: "S" },
    ],
    toDrafts(grades),
  );
  expect([...assign]).toEqual([[A1, "g1"], [A2, "g2"]]);
});

test("paint 는 고른 좌석을 칠하고 null 이면 미판매로 지운다, 원본은 그대로", () => {
  const base = new Map([[A1, "g1"]]);
  const painted = paint(base, [A2, A3], "g2");
  expect([...painted]).toEqual([[A1, "g1"], [A2, "g2"], [A3, "g2"]]);
  const erased = paint(painted, [A1], null);
  expect(erased.has(A1)).toBe(false);
  expect([...base]).toEqual([[A1, "g1"]]);
});

test("dropGrade 는 그 등급 좌석만 미판매로", () => {
  const out = dropGrade(new Map([[A1, "g1"], [A2, "g2"], [A3, "g1"]]), "g1");
  expect([...out]).toEqual([[A2, "g2"]]);
});

test("sectionValue: 한 등급 / 전부 미판매 / 섞임(판매+미판매 포함)", () => {
  const keys = [A1, A2];
  expect(sectionValue(new Map([[A1, "g1"], [A2, "g1"]]), keys)).toBe("g1");
  expect(sectionValue(new Map(), keys)).toBeNull();
  expect(sectionValue(new Map([[A1, "g1"], [A2, "g2"]]), keys)).toBe("mixed");
  expect(sectionValue(new Map([[A1, "g1"]]), keys)).toBe("mixed");
});

test("등급 이름을 바꿔도 key 로 묶여 있어 toPayload 의 좌석 grade 가 새 이름이다", () => {
  const drafts: GradeDraft[] = toDrafts(grades).map((d) => (d.key === "g1" ? { ...d, name: "VVIP" } : d));
  const payload = toPayload(drafts, new Map([[A1, "g1"]]));
  expect(payload.grades[0]).toEqual({ seq: 1, name: "VVIP", price: 150000, color: "#e11d48" });
  expect(payload.seats).toEqual([{ section: "A", rowNumber: "1", seatNumber: 1, grade: "VVIP" }]);
});

test("toPayload 는 이름이 빈 등급과 그 좌석을 빼고, 배열 순서를 지킨다", () => {
  const drafts: GradeDraft[] = [
    { key: "n1", seq: null, name: "  S  ", price: 90000, color: "#0284c7" },
    { key: "g1", seq: 1, name: "  ", price: 150000, color: "#e11d48" },
    ...toDrafts(grades).slice(1),
  ];
  const payload = toPayload(drafts, new Map([[A1, "g1"], [A2, "n1"]]));
  expect(payload.grades.map((g) => g.name)).toEqual(["S", "R"]);
  expect(payload.seats).toEqual([{ section: "A", rowNumber: "1", seatNumber: 2, grade: "S" }]);
});

test("섹션·줄 이름에 | 가 없다고 가정하지 않아도 seatKey 는 마지막 두 칸으로 되돌린다", () => {
  const key = seatKeyOf("1층|A", "가", 7);
  const payload = toPayload(toDrafts(grades), new Map([[key, "g2"]]));
  expect(payload.seats).toEqual([{ section: "1층|A", rowNumber: "가", seatNumber: 7, grade: "R" }]);
});

test("countUnnamedGradeSeats 는 이름이 비었거나 공백뿐인 등급에 칠한 좌석만 센다", () => {
  const drafts: GradeDraft[] = [
    ...toDrafts(grades),
    { key: "n1", seq: null, name: "", price: 0, color: "#000000" },
    { key: "n2", seq: null, name: "  ", price: 0, color: "#000000" },
  ];
  expect(countUnnamedGradeSeats(drafts, new Map([[A1, "g1"], [A2, "n1"], [A3, "n2"]]))).toBe(2);
  expect(countUnnamedGradeSeats(drafts, new Map([[A1, "g1"]]))).toBe(0);
});

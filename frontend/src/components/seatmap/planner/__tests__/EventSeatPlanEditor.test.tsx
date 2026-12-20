import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import EventSeatPlanEditor from "../EventSeatPlanEditor";
import { newRow } from "@/components/seatmap/core/rowGeometry";
import { MIXED_SECTION_COLOR, UNSOLD_COLOR } from "@/components/seatmap/core/gradeColors";
import { SeatPlanPayload, SeatPlanResponse } from "@/lib/api/seatPlan";
import { stubSvgGeometry } from "@/test-utils/svgGeometry";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

let restore: () => void;
beforeEach(() => {
  restore = stubSvgGeometry();
});
afterEach(() => restore());

const VIP = { seq: 1, name: "VIP", price: 150000, color: "#e11d48" };
const R = { seq: 2, name: "R", price: 110000, color: "#7c3aed" };

const anchor = (id: string, x: number, y: number) => ({ id, x, y, handleIn: null, handleOut: null });
const rect = (id: string, name: string, x: number) => ({
  id,
  name,
  color: "#4f46e5",
  anchors: [anchor(`${id}a`, x, 0), anchor(`${id}b`, x + 100, 0), anchor(`${id}c`, x + 100, 40), anchor(`${id}d`, x, 40)],
});
const rowA = (id: string, seatCount: number, x: number) => ({ ...newRow(id, seatCount, { x, y: 20 }), name: "A" });
// A구역 2석 + B구역 1석
const doc = {
  version: 1,
  sections: [rect("s1", "A구역", 0), rect("s2", "B구역", 200)],
  rowsBySection: { s1: [rowA("ra", 2, 30)], s2: [rowA("rb", 1, 220)] },
};
const A1 = "A구역 A열 1번";
const A2 = "A구역 A열 2번";
const B1 = "B구역 A열 1번";
const seatA = (n: number, grade: string) => ({ section: "A구역", rowNumber: "A", seatNumber: n, grade });

function setup(plan: SeatPlanResponse, layout: object | null = doc) {
  let sent: SeatPlanPayload | undefined;
  let status = 204;
  let failBody: object | null = null;
  server.use(
    http.get(`${BASE_URL}/venues/1/layout`, () =>
      HttpResponse.json({ layoutJson: layout ? JSON.stringify(layout) : null }),
    ),
    http.put(`${BASE_URL}/events/E1/seat-plan`, async ({ request }) => {
      sent = (await request.json()) as SeatPlanPayload;
      return failBody ? HttpResponse.json(failBody, { status }) : new HttpResponse(null, { status });
    }),
  );
  const user = userEvent.setup();
  const utils = render(<EventSeatPlanEditor eventId="E1" venueSeq={1} initialPlan={plan} />);
  const svg = () => utils.container.querySelector("svg")!;
  const seat = (name: string) => screen.getByRole("button", { name });
  const center = (name: string) => ({
    clientX: Number(seat(name).getAttribute("cx")),
    clientY: Number(seat(name).getAttribute("cy")),
  });
  const save = async () => {
    await user.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toBeDefined());
    return sent!;
  };
  const click = (name: string, opts: object = {}) => {
    fireEvent.pointerDown(seat(name), { ...center(name), button: 0, pointerId: 1, ...opts });
    fireEvent.pointerUp(svg(), { ...center(name), pointerId: 1, ...opts });
  };
  const marquee = (x1: number, y1: number, x2: number, y2: number, opts: object = {}) => {
    fireEvent.pointerDown(svg(), { clientX: x1, clientY: y1, button: 0, pointerId: 1, ...opts });
    fireEvent.pointerMove(svg(), { clientX: x2, clientY: y2, buttons: 1, pointerId: 1, ...opts });
    fireEvent.pointerUp(svg(), { clientX: x2, clientY: y2, pointerId: 1, ...opts });
  };
  const sectionSelect = (name: string) => screen.getByRole("combobox", { name: `${name} 등급` });
  const outlines = () => [...utils.container.querySelectorAll("svg > g > path")];
  const fail = (code: number, body: object) => {
    status = code;
    failBody = body;
  };
  return { ...utils, user, svg, seat, save, click, marquee, sectionSelect, outlines, fail, lastSent: () => sent };
}

const twoGrades: SeatPlanResponse = { grades: [VIP, R], seats: [] };

// ---- 기존 유지 ----

test("가격을 숫자로 입력하면 3자리 콤마로 표시된다", async () => {
  const { user } = setup({ grades: [{ ...VIP, price: 0 }], seats: [] }, null);
  const price = await screen.findByPlaceholderText("가격");
  await user.type(price, "30000");
  expect(price).toHaveValue("30,000");
});

test("저장 시 가격은 콤마 없는 숫자로 전송된다", async () => {
  const { user, save } = setup({ grades: [{ ...VIP, price: 0 }], seats: [] }, null);
  await user.type(await screen.findByPlaceholderText("가격"), "1000");
  expect((await save()).grades[0].price).toBe(1000);
});

test("등급이 없는 섹션도 테두리를 그린다", async () => {
  const { outlines } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  expect(outlines()).toHaveLength(2);
});

test("좌석 반지름은 줄에 저장된 좌석 크기를 쓴다", async () => {
  setup(twoGrades, { ...doc, rowsBySection: { ...doc.rowsBySection, s1: [{ ...rowA("ra", 2, 30), seatRadius: 10 }] } });
  expect(await screen.findByRole("button", { name: A1 })).toHaveAttribute("r", "10");
});

// ---- 캔버스 좌석 선택 ----

test("빈 곳을 드래그하면 마퀴 안 좌석이 선택되고 패널에 '선택 N석'이 나온다", async () => {
  const { marquee } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  marquee(0, 0, 150, 40);
  expect(screen.getByText("선택 2석")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: A1 })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: B1 })).toHaveAttribute("aria-pressed", "false");
});

test("좌석 클릭은 그 좌석만, Shift+클릭은 추가·해제", async () => {
  const { click } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  click(A1);
  click(A2);
  expect(screen.getByText("선택 1석")).toBeInTheDocument();
  click(B1, { shiftKey: true });
  expect(screen.getByText("선택 2석")).toBeInTheDocument();
  click(A2, { shiftKey: true });
  expect(screen.getByText("선택 1석")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: B1 })).toHaveAttribute("aria-pressed", "true");
});

test("가운데 버튼 드래그는 화면을 옮기고 선택은 그대로", async () => {
  const { click, svg } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  click(A1);
  const before = svg().querySelector(":scope > g")!.getAttribute("transform");
  fireEvent.pointerDown(svg(), { clientX: 500, clientY: 500, button: 1, pointerId: 2 });
  fireEvent.pointerMove(svg(), { clientX: 560, clientY: 500, buttons: 4, pointerId: 2 });
  fireEvent.pointerUp(svg(), { clientX: 560, clientY: 500, button: 1, pointerId: 2 });
  expect(svg().querySelector(":scope > g")!.getAttribute("transform")).not.toBe(before);
  expect(screen.getByText("선택 1석")).toBeInTheDocument();
});

test("Esc 는 선택을 해제한다", async () => {
  const { click, user } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  click(A1);
  await user.keyboard("{Escape}");
  expect(screen.queryByText(/^선택 \d+석$/)).not.toBeInTheDocument();
});

test("사용 안 함·번호 없는 좌석은 마퀴에 들어가도 선택되지 않는다", async () => {
  // 줄 B: 시작 15, 가운데 좌석 사용 안 함 + 건너뛰기 → [15, (사용 안 함), 16]
  const rowB = { ...newRow("rb", 3, { x: 50, y: 20 }), name: "B", startNumber: 15, unavailable: [1], skipUnavailableNumbers: true };
  const { marquee } = setup(twoGrades, {
    version: 1,
    sections: [rect("s1", "A구역", 0)],
    rowsBySection: { s1: [rowB] },
  });
  await screen.findByRole("button", { name: "A구역 B열 15번" });
  expect(screen.getAllByRole("button", { name: /^A구역 B열/ })).toHaveLength(2);
  marquee(-500, -500, 1500, 1500);
  expect(screen.getByText("선택 2석")).toBeInTheDocument();
});

// ---- 등급표·칠하기·저장 ----

test("처음 열면 GET 좌석 목록대로 좌석별 등급이 복원되고 목록에 없는 좌석은 미판매다", async () => {
  const { seat } = setup({ grades: [VIP, R], seats: [seatA(1, "VIP"), seatA(2, "R")] });
  await screen.findByRole("button", { name: A1 });
  expect(seat(A1)).toHaveAttribute("fill", VIP.color);
  expect(seat(A2)).toHaveAttribute("fill", R.color);
  expect(seat(B1)).toHaveAttribute("fill", UNSOLD_COLOR);
});

test("새 등급은 아직 안 쓴 팔레트 색을 받는다", async () => {
  const { user } = setup({ grades: [VIP], seats: [] }, null);
  await user.click(await screen.findByRole("button", { name: "+ 등급 추가" }));
  const swatches = screen.getAllByRole("button", { name: /색$/ });
  expect(swatches).toHaveLength(2);
  expect(swatches[1]).toHaveStyle({ backgroundColor: "#7c3aed" });
});

test("색 견본에서 팔레트 색을 고르면 등급 색과 좌석 색이 바뀐다", async () => {
  const { user, seat, save } = setup({ grades: [VIP], seats: [seatA(1, "VIP")] });
  await screen.findByRole("button", { name: A1 });
  await user.click(screen.getByRole("button", { name: "VIP 색" }));
  await user.click(screen.getByRole("button", { name: "#0284c7" }));
  expect(seat(A1)).toHaveAttribute("fill", "#0284c7");
  expect((await save()).grades[0].color).toBe("#0284c7");
});

test("섹션 드롭다운으로 등급을 고르면 그 섹션 모든 좌석이 칠해지고, 섞이면 '혼합'으로 보인다", async () => {
  const { user, seat, sectionSelect, click } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  await user.selectOptions(sectionSelect("A구역"), "VIP");
  expect(seat(A1)).toHaveAttribute("fill", VIP.color);
  expect(seat(A2)).toHaveAttribute("fill", VIP.color);
  expect(seat(B1)).toHaveAttribute("fill", UNSOLD_COLOR);

  click(A2);
  await user.click(within(screen.getByRole("group", { name: "선택 좌석 등급" })).getByRole("button", { name: "R" }));
  expect(sectionSelect("A구역")).toHaveDisplayValue("혼합");
});

test("선택한 좌석에 등급 버튼을 누르면 그 좌석만 칠해지고, '미판매'는 지운다", async () => {
  const { user, seat, click } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  click(A1);
  const panel = () => within(screen.getByRole("group", { name: "선택 좌석 등급" }));
  await user.click(panel().getByRole("button", { name: "R" }));
  expect(seat(A1)).toHaveAttribute("fill", R.color);
  expect(seat(A2)).toHaveAttribute("fill", UNSOLD_COLOR);
  await user.click(panel().getByRole("button", { name: "미판매" }));
  expect(seat(A1)).toHaveAttribute("fill", UNSOLD_COLOR);
});

test("등급을 지우면 그 등급 좌석은 미판매가 된다", async () => {
  const { user, seat, save } = setup({ grades: [VIP, R], seats: [seatA(1, "VIP"), seatA(2, "R")] });
  await screen.findByRole("button", { name: A1 });
  await user.click(screen.getByRole("button", { name: "VIP 삭제" }));
  expect(seat(A1)).toHaveAttribute("fill", UNSOLD_COLOR);
  const sent = await save();
  expect(sent.grades.map((g) => g.name)).toEqual(["R"]);
  expect(sent.seats).toEqual([seatA(2, "R")]);
});

test("좌석을 칠한 뒤 등급 이름을 바꿔도 배정이 유지되어 새 이름으로 저장된다", async () => {
  const { user, sectionSelect, save } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  await user.selectOptions(sectionSelect("A구역"), "VIP");
  const name = screen.getAllByPlaceholderText("등급명 (예: VIP)")[0];
  await user.clear(name);
  await user.type(name, "VVIP");
  const sent = await save();
  expect(sent.grades[0]).toEqual({ ...VIP, name: "VVIP" });
  expect(sent.seats).toEqual(expect.arrayContaining([seatA(1, "VVIP"), seatA(2, "VVIP")]));
  expect(sent.seats).toHaveLength(2);
});

test("저장 시 등급표(seq·이름·가격·색, 표 순서)와 판매 좌석별 등급 이름을 보낸다", async () => {
  const { user, sectionSelect, save } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  await user.click(screen.getByRole("button", { name: "+ 등급 추가" }));
  await user.type(screen.getAllByPlaceholderText("등급명 (예: VIP)")[2], "S");
  await user.type(screen.getAllByPlaceholderText("가격")[2], "90000");
  await user.selectOptions(sectionSelect("B구역"), "S");
  const sent = await save();
  expect(sent.grades).toEqual([VIP, R, { seq: null, name: "S", price: 90000, color: "#0284c7" }]);
  expect(sent.seats).toEqual([{ section: "B구역", rowNumber: "A", seatNumber: 1, grade: "S" }]);
});

test("섹션 도형은 한 등급이면 그 색, 섞이면 혼합색, 판매 좌석이 없으면 미판매색", async () => {
  const { outlines } = setup({ grades: [VIP, R], seats: [seatA(1, "VIP"), seatA(2, "R")] });
  await screen.findByRole("button", { name: A1 });
  expect(outlines()[0]).toHaveAttribute("stroke", MIXED_SECTION_COLOR);
  expect(outlines()[1]).toHaveAttribute("stroke", UNSOLD_COLOR);
});

test("한 등급만 칠한 섹션의 도형은 그 등급 색이다", async () => {
  const { outlines } = setup({ grades: [VIP], seats: [seatA(1, "VIP"), seatA(2, "VIP")] });
  await screen.findByRole("button", { name: A1 });
  expect(outlines()[0]).toHaveAttribute("stroke", VIP.color);
});

test("저장 실패 시 서버가 준 사유를 보여준다", async () => {
  const { user, fail } = setup(twoGrades, null);
  fail(400, { detail: "등급 이름이 중복되었습니다: VIP" });
  await user.click(await screen.findByRole("button", { name: "저장" }));
  expect(await screen.findByText("등급 이름이 중복되었습니다: VIP")).toBeInTheDocument();
});

const booked = (...seats: object[]) => ({
  detail: `예매된 좌석 ${seats.length}석은 미판매로 바꿀 수 없습니다.`,
  code: "SEAT_PLAN_BOOKED_SEATS",
  seats,
});

test("예매된 좌석 때문에 막히면 그 좌석만 지도에 선택하고, 등급을 칠해 다시 저장할 수 있다", async () => {
  const { user, click, sectionSelect, fail, save, lastSent } = setup({
    grades: [VIP, R],
    seats: [seatA(1, "VIP"), seatA(2, "VIP")],
  });
  await screen.findByRole("button", { name: A1 });
  await user.selectOptions(sectionSelect("A구역"), "");
  click(B1); // 이전 선택은 바뀐다
  fail(409, booked({ section: "A구역", rowNumber: "A", seatNumber: 2 }));
  await save();

  expect(
    await screen.findByText(
      "예매된 좌석 1석은 미판매로 바꿀 수 없습니다. 지도에 선택해 두었으니 등급을 다시 지정해 주세요.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("선택 1석")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: A2 })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: B1 })).toHaveAttribute("aria-pressed", "false");

  await user.click(within(screen.getByRole("group", { name: "선택 좌석 등급" })).getByRole("button", { name: "R" }));
  await user.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(lastSent()?.seats).toEqual([seatA(2, "R")]));
});

test("막힌 좌석이 지금 배치도에 없으면 서버 사유만 보여준다", async () => {
  const { save, fail } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  fail(409, booked({ section: "C구역", rowNumber: "A", seatNumber: 1 }));
  await save();

  expect(await screen.findByText("예매된 좌석 1석은 미판매로 바꿀 수 없습니다.")).toBeInTheDocument();
  expect(screen.queryByText(/^선택 \d+석$/)).not.toBeInTheDocument();
});

test("이름 없는 등급으로 칠한 좌석이 있으면 저장하지 않고 좌석 수를 알린다", async () => {
  const { user, sectionSelect, save } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  await user.click(screen.getByRole("button", { name: "+ 등급 추가" }));
  await user.selectOptions(sectionSelect("A구역"), "이름 없는 등급");
  await user.click(screen.getByRole("button", { name: "저장" }));

  expect(
    await screen.findByText(
      "이름 없는 등급이 좌석 2석에 지정되어 있습니다. 등급명을 입력하거나 등급을 삭제해 주세요.",
    ),
  ).toBeInTheDocument();

  // 이름을 채우면 저장된다(앞의 저장은 요청을 보내지 않았으므로 처음 받은 요청이 이것이다)
  await user.type(screen.getAllByPlaceholderText("등급명 (예: VIP)")[2], "S");
  const sent = await save();
  expect(sent.seats).toEqual([seatA(1, "S"), seatA(2, "S")]);
});

test("좌석을 칠하지 않은 이름 없는 등급은 빼고 저장한다", async () => {
  const { user, save } = setup(twoGrades);
  await screen.findByRole("button", { name: A1 });
  await user.click(screen.getByRole("button", { name: "+ 등급 추가" }));
  expect((await save()).grades).toEqual([VIP, R]);
});

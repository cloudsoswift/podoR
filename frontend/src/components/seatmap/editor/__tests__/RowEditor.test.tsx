import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newRow } from "@/components/seatmap/core/rowGeometry";
import { SeatRow } from "@/components/seatmap/core/seatTypes";
import { Section } from "@/components/seatmap/core/types";
import { stubSvgGeometry } from "@/test-utils/svgGeometry";
import RowEditor from "../RowEditor";

const anchor = (id: string, x: number, y: number) => ({ id, x, y, handleIn: null, handleOut: null });
const section: Section = {
  id: "s1",
  name: "A구역",
  color: "#4f46e5",
  anchors: [anchor("a", 0, 0), anchor("b", 400, 0), anchor("c", 400, 300), anchor("d", 0, 300)],
};

let restore: () => void;
beforeEach(() => {
  restore = stubSvgGeometry();
});
afterEach(() => restore());

function setup(initialRows?: SeatRow[], onExit = jest.fn()) {
  const user = userEvent.setup();
  const utils = render(<RowEditor section={section} initialRows={initialRows} onExit={onExit} />);
  const svg = utils.container.querySelector("svg")!;
  // 콘텐츠 그룹의 카메라(translate(tx ty) scale(z))로 콘텐츠 좌표를 화면 좌표로 바꾼다.
  const toScreen = (x: number, y: number) => {
    const t = svg.querySelector(":scope > g")!.getAttribute("transform")!;
    const [tx, ty, z] = (t.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number);
    return { clientX: x * z + tx, clientY: y * z + ty, pointerId: 1 };
  };
  const seatAt = (key: string) => {
    const c = utils.container.querySelector(`[data-seat-key="${key}"] circle`)!;
    return [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))] as const;
  };
  const circles = () => utils.container.querySelectorAll("[data-seat-key] circle");
  // 줄의 첫 좌석을 클릭한다.
  const clickRow = (rowId: string) => {
    const at = toScreen(...seatAt(`${rowId}#0`));
    fireEvent.pointerDown(svg, { ...at, button: 0 });
    fireEvent.pointerUp(svg, at);
  };
  const rowIds = () => [...utils.container.querySelectorAll("[data-row-id]")].map((g) => g.getAttribute("data-row-id")!);
  return { ...utils, user, svg, toScreen, seatAt, circles, rowIds, onExit, clickRow };
}

test("줄 추가 → 패널에 줄 입력칸, 요약 갱신", async () => {
  const { user, circles } = setup();
  const count = screen.getByLabelText("새 줄 좌석 수");
  await user.clear(count);
  await user.type(count, "4");
  await user.click(screen.getByRole("button", { name: "줄 추가" }));
  expect(circles()).toHaveLength(4);
  expect(screen.getByLabelText("줄 이름")).toBeInTheDocument();
  expect(screen.getByText("저장 좌석 4석 · 줄 1개")).toBeInTheDocument();
});

test("줄 이름을 넣으면 이름 없는 줄 표시가 사라진다", async () => {
  const { user, container } = setup([newRow("r1", 3, { x: 100, y: 100 })]);
  fireEvent.keyDown(window, { key: "Escape" });
  await user.click(screen.getByRole("button", { name: "줄 추가" }));
  const added = container.querySelectorAll("[data-row-id]")[1];
  expect(added).toHaveAttribute("data-unnamed", "true");
  await user.type(screen.getByLabelText("줄 이름"), "A");
  expect(added).toHaveAttribute("data-unnamed", "false");
});

test("input keys: 입력칸의 Backspace/Delete 는 줄을 지우지 않는다", async () => {
  const { user, rowIds } = setup();
  await user.click(screen.getByRole("button", { name: "줄 추가" }));
  const name = screen.getByLabelText("줄 이름");
  await user.type(name, "AB");
  await user.keyboard("{Backspace}{Delete}");
  expect(rowIds()).toHaveLength(1);
  expect(name).toHaveValue("A");
});

test("ctrl+d: 선택 줄을 복제하고 브라우저 기본 동작을 막는다", async () => {
  const { user, rowIds, seatAt } = setup();
  await user.click(screen.getByRole("button", { name: "줄 추가" }));
  await user.type(screen.getByLabelText("줄 이름"), "A");
  const notPrevented = fireEvent.keyDown(window, { key: "d", ctrlKey: true });
  expect(notPrevented).toBe(false);
  const ids = rowIds();
  expect(ids).toHaveLength(2);
  expect(screen.getByLabelText("줄 이름")).toHaveValue("A");
  expect(seatAt(`${ids[1]}#0`)[1]).toBeCloseTo(seatAt(`${ids[0]}#0`)[1] + 20);
});

test("Delete: 줄 모드는 선택 줄 삭제", async () => {
  const { user, rowIds } = setup();
  await user.click(screen.getByRole("button", { name: "줄 추가" }));
  fireEvent.keyDown(window, { key: "Delete" });
  expect(rowIds()).toHaveLength(0);
});

test("좌석 모드: 마퀴로 고른 좌석을 사용 안 함 → 건너뛰기면 저장 좌석이 준다", async () => {
  const { user, svg, toScreen, seatAt } = setup([{ ...newRow("r1", 8, { x: 200, y: 150 }), name: "A" }]);
  // 줄 선택 후 건너뛰기 켜기
  fireEvent.pointerDown(svg, { ...toScreen(...seatAt("r1#0")), button: 0 });
  fireEvent.pointerUp(svg, toScreen(...seatAt("r1#0")));
  await user.click(screen.getByLabelText("사용 안 하는 좌석은 번호 건너뛰기"));
  await user.click(screen.getByRole("button", { name: "좌석" }));
  const [x0, y0] = seatAt("r1#0");
  const [x1] = seatAt("r1#1");
  fireEvent.pointerDown(svg, { ...toScreen(x0 - 5, y0 - 15), button: 0 });
  fireEvent.pointerMove(svg, { ...toScreen(x1 + 5, y0 + 15), buttons: 1 });
  fireEvent.pointerUp(svg, toScreen(x1 + 5, y0 + 15));
  expect(screen.getByText("2석 선택")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "사용 안 함" }));
  expect(screen.getByText("저장 좌석 6석 · 줄 1개")).toBeInTheDocument();
});

test("사용 안 함 좌석도 건너뛰기가 꺼져 있으면 번호를 가진다", async () => {
  setup([{ ...newRow("r1", 8, { x: 200, y: 150 }), name: "A", unavailable: [0, 1] }]);
  expect(screen.getByText("저장 좌석 8석 · 줄 1개")).toBeInTheDocument();
});

test("패널의 좌석 수를 바꾸면 끝 쪽으로 늘고 첫 좌석은 그대로", async () => {
  const { user, circles, seatAt, svg, toScreen } = setup([{ ...newRow("r1", 4, { x: 200, y: 150 }), name: "A" }]);
  const first = seatAt("r1#0");
  fireEvent.pointerDown(svg, { ...toScreen(...first), button: 0 });
  fireEvent.pointerUp(svg, toScreen(...first));
  const count = screen.getByLabelText("좌석 수");
  await user.clear(count);
  await user.type(count, "6");
  await user.tab();
  expect(circles()).toHaveLength(6);
  expect(seatAt("r1#0")[0]).toBeCloseTo(first[0]);
});

test("← 섹션: 현재 줄로 onExit", async () => {
  const rows = [{ ...newRow("r1", 2, { x: 200, y: 150 }), name: "A" }];
  const { user, onExit } = setup(rows);
  await user.click(screen.getByRole("button", { name: "← 섹션" }));
  expect(onExit).toHaveBeenCalledWith(rows);
});

test("ctrl+d: 줄 이름 입력칸에 포커스가 있어도 복제하고 기본 동작을 막는다", async () => {
  const { user, rowIds } = setup();
  await user.click(screen.getByRole("button", { name: "줄 추가" }));
  const name = screen.getByLabelText("줄 이름");
  await user.type(name, "A");
  const notPrevented = fireEvent.keyDown(name, { key: "d", ctrlKey: true });
  expect(notPrevented).toBe(false);
  expect(rowIds()).toHaveLength(2);
});

test("패널 숫자 입력은 입력하던 줄에 반영되고, 다른 줄로 바꿔도 새 줄에 섞이지 않는다", async () => {
  const rows = [
    { ...newRow("ra", 3, { x: 200, y: 100 }), name: "A" },
    { ...newRow("rb", 3, { x: 200, y: 200 }), name: "B" },
  ];
  const { user, svg, toScreen, seatAt } = setup(rows);
  const click = (key: string) => {
    fireEvent.pointerDown(svg, { ...toScreen(...seatAt(key)), button: 0 });
    fireEvent.pointerUp(svg, toScreen(...seatAt(key)));
  };
  click("ra#0");
  const start = screen.getByLabelText("시작 번호");
  await user.clear(start);
  await user.type(start, "15");
  // 입력칸에서 바로 다른 줄을 고른다(포인터다운이 blur 보다 먼저 처리된다).
  click("rb#0");
  fireEvent.blur(start);
  expect(screen.getByLabelText("줄 이름")).toHaveValue("B");
  expect(screen.getByLabelText("시작 번호")).toHaveValue(1);
  click("ra#0");
  expect(screen.getByLabelText("시작 번호")).toHaveValue(15);
});

test("줄 이름 입력은 10자까지", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "줄 추가" }));
  const name = screen.getByLabelText("줄 이름");
  await user.type(name, "123456789012");
  expect(name).toHaveValue("1234567890");
});

const named = (id: string, y: number, name: string) => ({ ...newRow(id, 3, { x: 100, y }), name });

test("이름 없는 줄을 클릭하면 줄 이름 칸에 포커스", async () => {
  const { clickRow } = setup([named("r1", 100, "")]);
  clickRow("r1");
  await waitFor(() => expect(screen.getByLabelText("줄 이름")).toHaveFocus());
});

test("이름 있는 줄을 클릭하면 포커스를 옮기지 않아 Delete 로 지울 수 있다", async () => {
  const { user, clickRow, rowIds } = setup([named("r1", 100, "A")]);
  clickRow("r1");
  expect(document.body).toHaveFocus();
  await user.keyboard("{Delete}");
  expect(rowIds()).toHaveLength(0);
});

test("Enter: 화면 순서상 다음 줄을 선택하고 이름 칸에 포커스", async () => {
  // 배열 순서와 화면 순서가 다르다(r2 가 위).
  const { user, clickRow } = setup([named("r1", 200, "B"), named("r2", 100, "A")]);
  clickRow("r2");
  await user.click(screen.getByLabelText("줄 이름"));
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("줄 이름")).toHaveValue("B");
  expect(screen.getByLabelText("줄 이름")).toHaveFocus();
});

test("Enter: 마지막 줄이면 그대로", async () => {
  const { user, clickRow } = setup([named("r1", 100, "A"), named("r2", 200, "B")]);
  clickRow("r2");
  await user.click(screen.getByLabelText("줄 이름"));
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("줄 이름")).toHaveValue("B");
});

test("IME 조합 중 Enter 는 다음 줄로 넘어가지 않는다", () => {
  const { clickRow } = setup([named("r1", 100, "A"), named("r2", 200, "B")]);
  clickRow("r1");
  fireEvent.keyDown(screen.getByLabelText("줄 이름"), { key: "Enter", isComposing: true });
  expect(screen.getByLabelText("줄 이름")).toHaveValue("A");
});

test("Esc: 이름 칸에서 포커스만 빠지고 선택은 유지, 이어서 Delete 로 삭제", async () => {
  const { user, clickRow, rowIds } = setup([named("r1", 100, "")]);
  clickRow("r1");
  await waitFor(() => expect(screen.getByLabelText("줄 이름")).toHaveFocus());
  await user.keyboard("{Escape}");
  expect(screen.getByLabelText("줄 이름")).not.toHaveFocus();
  await user.keyboard("{Delete}");
  expect(rowIds()).toHaveLength(0);
});

/** 콘텐츠 좌표 (50,50)–(150,250) 마퀴로 줄을 고른다. */
function marqueeAll(svg: SVGSVGElement, toScreen: (x: number, y: number) => object) {
  fireEvent.pointerDown(svg, { ...toScreen(50, 50), button: 0 });
  fireEvent.pointerMove(svg, { ...toScreen(150, 250), buttons: 1 });
  fireEvent.pointerUp(svg, toScreen(150, 250));
}
const listInputs = () => screen.getAllByLabelText(/^줄 이름 \d+$/) as HTMLInputElement[];
const threeRows = () => [named("r1", 200, "B"), named("r2", 100, ""), named("r3", 150, "C")];

test("여러 줄을 선택하면 화면 위→아래 순서로 이름 칸 목록", () => {
  const { svg, toScreen } = setup(threeRows());
  marqueeAll(svg, toScreen);
  expect(listInputs().map((i) => i.getAttribute("aria-label"))).toEqual(["줄 이름 1", "줄 이름 2", "줄 이름 3"]);
  expect(listInputs().map((i) => i.value)).toEqual(["", "C", "B"]);
});

test("목록 칸에 입력하면 그 줄 이름이 바뀐다", async () => {
  const { user, svg, toScreen, container } = setup(threeRows());
  marqueeAll(svg, toScreen);
  await user.type(screen.getByLabelText("줄 이름 1"), "A");
  expect(container.querySelector('[data-row-id="r2"]')).toHaveAttribute("data-unnamed", "false");
});

test("목록 칸 Enter 는 다음 칸으로, 마지막 칸은 포커스를 뺀다, 조합 중 Enter 는 무시", async () => {
  const { user, svg, toScreen } = setup(threeRows());
  marqueeAll(svg, toScreen);
  await user.click(screen.getByLabelText("줄 이름 1"));
  fireEvent.keyDown(screen.getByLabelText("줄 이름 1"), { key: "Enter", isComposing: true });
  expect(screen.getByLabelText("줄 이름 1")).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("줄 이름 2")).toHaveFocus();
  await user.keyboard("{Enter}{Enter}");
  expect(document.body).toHaveFocus();
});

test("목록 칸 Esc 는 포커스만 빼고 선택은 유지", async () => {
  const { user, svg, toScreen } = setup(threeRows());
  marqueeAll(svg, toScreen);
  await user.click(screen.getByLabelText("줄 이름 2"));
  await user.keyboard("{Escape}");
  expect(document.body).toHaveFocus();
  expect(listInputs()).toHaveLength(3);
});

test("목록 칸에서 Ctrl+D 는 복제하지 않고 브라우저 기본 동작만 막는다", async () => {
  const { user, svg, toScreen, rowIds } = setup(threeRows());
  marqueeAll(svg, toScreen);
  await user.click(screen.getByLabelText("줄 이름 1"));
  const notPrevented = fireEvent.keyDown(screen.getByLabelText("줄 이름 1"), { key: "d", ctrlKey: true });
  expect(notPrevented).toBe(false);
  expect(rowIds()).toHaveLength(3);
});

test("목록 칸에 포커스·마우스가 가면 그 줄을 캔버스에서 강조", () => {
  const { svg, toScreen, container } = setup(threeRows());
  marqueeAll(svg, toScreen);
  const r3 = () => container.querySelector('[data-row-id="r3"]');
  fireEvent.focus(screen.getByLabelText("줄 이름 2"));
  expect(r3()).toHaveAttribute("data-highlighted", "true");
  fireEvent.blur(screen.getByLabelText("줄 이름 2"));
  expect(r3()).not.toHaveAttribute("data-highlighted", "true");
  fireEvent.mouseEnter(screen.getByLabelText("줄 이름 2"));
  expect(r3()).toHaveAttribute("data-highlighted", "true");
  fireEvent.mouseLeave(screen.getByLabelText("줄 이름 2"));
  expect(r3()).not.toHaveAttribute("data-highlighted", "true");
});

test("다른 칸 위를 마우스가 지나가도 포커스한 칸의 줄 강조로 돌아온다", () => {
  const { svg, toScreen, container } = setup(threeRows());
  marqueeAll(svg, toScreen);
  fireEvent.focus(screen.getByLabelText("줄 이름 2"));
  fireEvent.mouseEnter(screen.getByLabelText("줄 이름 1"));
  expect(container.querySelector('[data-row-id="r2"]')).toHaveAttribute("data-highlighted", "true");
  fireEvent.mouseLeave(screen.getByLabelText("줄 이름 1"));
  expect(container.querySelector('[data-row-id="r3"]')).toHaveAttribute("data-highlighted", "true");
});

test("브라우저가 pointerdown 뒤 mousedown 으로 포커스를 빼도, 이름 없는 줄 클릭 후 이름 칸에 포커스", async () => {
  const { svg, toScreen, seatAt } = setup([named("r1", 100, "")]);
  const at = toScreen(...seatAt("r1#0"));
  fireEvent.pointerDown(svg, { ...at, button: 0 });
  // 실제 브라우저: 이어지는 mousedown 의 기본 동작이 포커스를 body 로 돌린다.
  (document.activeElement as HTMLElement | null)?.blur();
  fireEvent.pointerUp(svg, at);
  await waitFor(() => expect(screen.getByLabelText("줄 이름")).toHaveFocus());
});

test("Safari 조합 확정 Enter(keyCode 229)는 다음 줄·칸으로 넘어가지 않는다", () => {
  const { clickRow, svg, toScreen } = setup([named("r1", 100, "A"), named("r2", 200, "B")]);
  clickRow("r1");
  fireEvent.keyDown(screen.getByLabelText("줄 이름"), { key: "Enter", keyCode: 229 });
  expect(screen.getByLabelText("줄 이름")).toHaveValue("A");
  marqueeAll(svg, toScreen);
  screen.getByLabelText("줄 이름 1").focus();
  fireEvent.keyDown(screen.getByLabelText("줄 이름 1"), { key: "Enter", keyCode: 229 });
  expect(screen.getByLabelText("줄 이름 1")).toHaveFocus();
});

test("강조 줄은 선택 줄과 다른 색으로 그린다", () => {
  const { svg, toScreen, container } = setup(threeRows());
  marqueeAll(svg, toScreen);
  fireEvent.focus(screen.getByLabelText("줄 이름 2"));
  const stroke = (id: string) => container.querySelector(`[data-seat-key="${id}#0"] circle`)!.getAttribute("stroke");
  expect(stroke("r1")).toBe("#4f46e5");
  expect(stroke("r3")).not.toBe("#4f46e5");
});

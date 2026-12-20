import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import { newRow } from "@/components/seatmap/core/rowGeometry";
import { SeatmapPayload } from "@/components/seatmap/core/seatmapApi";
import { validateLayout } from "@/components/seatmap/core/layoutValidation";
import { Section } from "@/components/seatmap/core/types";
import SeatmapRegisterBar from "../SeatmapRegisterBar";

const anchor = (id: string, x: number, y: number) => ({ id, x, y, handleIn: null, handleOut: null });
const section: Section = {
  id: "s1",
  name: "A구역",
  color: "#000",
  anchors: [anchor("a", 0, 0), anchor("b", 300, 0), anchor("c", 300, 200), anchor("d", 0, 200)],
};

function stubRegister() {
  const bodies: SeatmapPayload[] = [];
  server.use(
    http.post(`${BASE_URL}/venues/1/seatmap`, async ({ request }) => {
      const body = (await request.json()) as SeatmapPayload;
      bodies.push(body);
      return HttpResponse.json({ venueSeq: 1, layoutSaved: true, seatCount: body.seats.length });
    }),
  );
  return bodies;
}

test("저장을 막는 문제가 있으면 저장하지 않는다", async () => {
  const bodies = stubRegister();
  const rows = { s1: [newRow("r1", 3, { x: 100, y: 100 })] };
  render(
    <SeatmapRegisterBar
      venueSeq={1}
      sections={[section]}
      rowsBySection={rows}
      problems={validateLayout([section], rows)}
    />,
  );
  // 사유는 캔버스 위 패널에서 보여 준다(바에는 표시하지 않아 에디터가 밀리지 않는다).
  expect(screen.queryByText("A구역: 이름 없는 줄 1개")).not.toBeInTheDocument();
  const save = screen.getByRole("button", { name: "저장" });
  expect(save).toBeDisabled();
  await userEvent.setup().click(save);
  expect(bodies).toHaveLength(0);
});

test("문제가 없으면 번호 있는 좌석을 보낸다", async () => {
  const bodies = stubRegister();
  const row = { ...newRow("r1", 3, { x: 100, y: 100 }), name: "A", unavailable: [1], skipUnavailableNumbers: true };
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [row] }} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0].seats).toHaveLength(2);
  expect(await screen.findByText(/저장 완료/)).toBeInTheDocument();
});

const preview = (cancelItemSeqs: number[], cancelOrderCount: number) => ({
  code: "SEATMAP_CANCEL_CONFIRM_REQUIRED",
  cancelSeatCount: cancelItemSeqs.length,
  cancelOrderCount,
  cancelItemSeqs,
  events: [
    {
      eventId: "E1",
      title: "봄 콘서트",
      eventDate: "2026-11-01T19:00:00",
      seatCount: cancelItemSeqs.length,
      orders: [
        {
          orderNumber: "O1",
          nickname: "포도",
          seats: cancelItemSeqs.map((itemSeq, i) => ({
            itemSeq, section: "A구역", rowNumber: "B", seatNumber: i + 1, grade: "VIP", price: 10000,
          })),
        },
      ],
    },
  ],
});

/** 확인 목록이 기대 목록과 같을 때만 저장, 아니면 409 + 미리보기(최신 목록). */
function stubConfirmFlow(itemSeqsPerCall: number[][]) {
  const bodies: SeatmapPayload[] = [];
  let call = 0;
  server.use(
    http.post(`${BASE_URL}/venues/1/seatmap`, async ({ request }) => {
      const body = (await request.json()) as SeatmapPayload;
      bodies.push(body);
      const expected = itemSeqsPerCall[Math.min(call++, itemSeqsPerCall.length - 1)];
      if (JSON.stringify(body.confirmedCancelItemSeqs) !== JSON.stringify(expected)) {
        return HttpResponse.json(preview(expected, 2), { status: 409 });
      }
      return HttpResponse.json({ venueSeq: 1, layoutSaved: true, seatCount: body.seats.length });
    }),
  );
  return bodies;
}

const namedRow = () => ({ ...newRow("r1", 3, { x: 100, y: 100 }), name: "A" });

test("예매가 취소되는 저장은 확인 창을 띄우고, 확인하면 미리보기의 예매 항목 ID 목록을 붙여 다시 보낸다", async () => {
  const bodies = stubConfirmFlow([[11, 12, 13]]);
  const user = userEvent.setup();
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [namedRow()] }} />);
  await user.click(screen.getByRole("button", { name: "저장" }));

  expect(await screen.findByText(/주문 2건\(3석\)/)).toBeInTheDocument();
  expect(screen.getByText(/봄 콘서트/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "예매 취소하고 저장" }));

  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[0].confirmedCancelItemSeqs).toBeUndefined();
  expect(bodies[1].confirmedCancelItemSeqs).toEqual([11, 12, 13]);
  expect(await screen.findByText(/저장 완료/)).toBeInTheDocument();
});

test("확인 창에서 돌아가면 다시 보내지 않는다", async () => {
  const bodies = stubConfirmFlow([[11, 12, 13]]);
  const user = userEvent.setup();
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [namedRow()] }} />);
  await user.click(screen.getByRole("button", { name: "저장" }));
  await user.click(await screen.findByRole("button", { name: "돌아가기" }));

  expect(screen.queryByText(/주문 2건/)).not.toBeInTheDocument();
  expect(bodies).toHaveLength(1);
});

test("확인하는 사이 취소 대상이 바뀌면 새 목록으로 다시 확인받는다", async () => {
  // 첫 요청 3석 → 확인 시점엔 이미 4석
  const bodies = stubConfirmFlow([[11, 12, 13], [11, 12, 13, 14], [11, 12, 13, 14]]);
  const user = userEvent.setup();
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [namedRow()] }} />);
  await user.click(screen.getByRole("button", { name: "저장" }));
  await user.click(await screen.findByRole("button", { name: "예매 취소하고 저장" }));

  expect(await screen.findByText(/주문 2건\(4석\)/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "예매 취소하고 저장" }));
  await waitFor(() => expect(bodies).toHaveLength(3));
  expect(bodies[2].confirmedCancelItemSeqs).toEqual([11, 12, 13, 14]);
  expect(await screen.findByText(/저장 완료/)).toBeInTheDocument();
});

const CHANGED_NOTICE = /확인하는 사이 취소될 예매가 바뀌었습니다/;

test("처음 뜬 확인 창에는 목록이 바뀌었다는 안내가 없다", async () => {
  stubConfirmFlow([[11, 12, 13]]);
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [namedRow()] }} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "저장" }));

  expect(await screen.findByText(/주문 2건\(3석\)/)).toBeInTheDocument();
  expect(screen.queryByText(CHANGED_NOTICE)).not.toBeInTheDocument();
});

test("확인 뒤 다시 뜬 확인 창은 개수가 같아도 목록이 바뀌었다고 알린다", async () => {
  // 확인하는 사이 13 이 취소되고 14 가 결제됨 — 개수(3석)는 그대로
  stubConfirmFlow([[11, 12, 13], [11, 12, 14], [11, 12, 14]]);
  const user = userEvent.setup();
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [namedRow()] }} />);
  await user.click(screen.getByRole("button", { name: "저장" }));
  const before = await screen.findByRole("region", { name: "취소될 예매 목록" });
  await user.click(screen.getByRole("button", { name: "예매 취소하고 저장" }));

  expect(await screen.findByText(CHANGED_NOTICE)).toBeInTheDocument();
  expect(screen.getByText(/주문 2건\(3석\)/)).toBeInTheDocument();
  expect(before).not.toBeInTheDocument(); // 목록을 새로 그려 스크롤·펼침 상태가 처음으로 돌아간다
});

test("확인 창에서 돌아갔다가 다시 저장하면 안내 없이 처음 확인 창을 띄운다", async () => {
  stubConfirmFlow([[11, 12, 13], [11, 12, 14], [11, 12, 14]]);
  const user = userEvent.setup();
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [namedRow()] }} />);
  await user.click(screen.getByRole("button", { name: "저장" }));
  await user.click(await screen.findByRole("button", { name: "예매 취소하고 저장" }));
  expect(await screen.findByText(CHANGED_NOTICE)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "돌아가기" }));

  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(await screen.findByText(/주문 2건\(3석\)/)).toBeInTheDocument();
  expect(screen.queryByText(CHANGED_NOTICE)).not.toBeInTheDocument();
});

test("일괄 취소 환불이 실패하면(ProblemDetail) detail 사유를 보여 준다", async () => {
  server.use(
    http.post(`${BASE_URL}/venues/1/seatmap`, () =>
      HttpResponse.json(
        { status: 502, detail: "환불에 실패한 예매가 있습니다: O1", failures: [] },
        { status: 502 },
      ),
    ),
  );
  const row = { ...newRow("r1", 3, { x: 100, y: 100 }), name: "A" };
  render(<SeatmapRegisterBar problems={[]} venueSeq={1} sections={[section]} rowsBySection={{ s1: [row] }} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "저장" }));
  expect(await screen.findByText("저장 실패 — (502) 환불에 실패한 예매가 있습니다: O1")).toBeInTheDocument();
});

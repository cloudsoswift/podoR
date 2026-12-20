import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SeatmapCancelPreview } from "@/components/seatmap/core/seatmapApi";
import CancelPreviewDetails from "../CancelPreviewDetails";

type EventItem = SeatmapCancelPreview["events"][number];

const spring: EventItem = {
  eventId: "E1",
  title: "봄 콘서트",
  eventDate: "2026-11-01T19:00:00",
  seatCount: 3,
  orders: [
    {
      orderNumber: "O1",
      nickname: "포도",
      seats: [
        { itemSeq: 11, section: "A구역", rowNumber: "B", seatNumber: 1, grade: "VIP", price: 150000 },
        { itemSeq: 12, section: "A구역", rowNumber: "B", seatNumber: 2, grade: "R", price: 110000 },
      ],
    },
    {
      orderNumber: "O2",
      nickname: "자두",
      seats: [{ itemSeq: 13, section: "B구역", rowNumber: "C", seatNumber: null, grade: "R", price: 110000 }],
    },
  ],
};
const autumn: EventItem = { ...spring, eventId: "E2", title: "가을 콘서트", seatCount: 1, orders: [spring.orders[1]] };

const preview = (events: EventItem[]): SeatmapCancelPreview => ({
  code: "SEATMAP_CANCEL_CONFIRM_REQUIRED",
  cancelSeatCount: 4,
  cancelOrderCount: 3,
  cancelItemSeqs: [11, 12, 13],
  events,
});

test("회차가 하나면 펼쳐서 주문별 예매자·좌석·금액을 보여 준다", () => {
  render(<CancelPreviewDetails preview={preview([spring])} changed={false} />);

  expect(screen.getByText("주문 3건(4석)")).toBeInTheDocument();
  expect(screen.getByText("2026-11-01 19:00")).toBeVisible();
  expect(screen.getByText("주문 2건 · 3석")).toBeVisible();

  const [first, second] = screen.getAllByRole("listitem", { name: /^주문 / });
  expect(first).toBeVisible();
  expect(within(first).getByText("O1")).toBeInTheDocument();
  expect(within(first).getByText("포도")).toBeInTheDocument();
  expect(within(first).getByText("A구역 B열 1번 · VIP")).toBeInTheDocument();
  expect(within(first).getByText("A구역 B열 2번 · R")).toBeInTheDocument();
  expect(within(first).getByText("260,000원")).toBeInTheDocument();
  expect(within(second).getByText("B구역 C열 · R")).toBeInTheDocument(); // 번호 없는 좌석
});

test("회차가 여럿이면 접어 두고, 누른 회차만 펼친다", async () => {
  render(<CancelPreviewDetails preview={preview([spring, autumn])} changed={false} />);

  expect(screen.getByText("봄 콘서트")).toBeVisible();
  expect(screen.getByText("O1")).not.toBeVisible();

  await userEvent.click(screen.getByText("봄 콘서트"));
  expect(screen.getByText("O1")).toBeVisible();
  expect(screen.getAllByText("O2")[1]).not.toBeVisible(); // 가을 콘서트는 그대로 접힘
});

test("목록이 바뀐 경우에만 안내를 보여 준다", () => {
  const { rerender } = render(<CancelPreviewDetails preview={preview([spring])} changed={false} />);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  rerender(<CancelPreviewDetails preview={preview([spring])} changed />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "확인하는 사이 취소될 예매가 바뀌었습니다. 바뀐 내용을 다시 확인해 주세요.",
  );
  // 목록만 스크롤된다 — 안내와 요약은 목록을 내려도 보인다
  const list = screen.getByRole("region", { name: "취소될 예매 목록" });
  expect(list).not.toContainElement(screen.getByRole("status"));
  expect(list).not.toContainElement(screen.getByText("주문 3건(4석)"));
  expect(list).toContainElement(screen.getByText("봄 콘서트"));
});

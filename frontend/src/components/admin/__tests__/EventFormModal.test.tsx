import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EventFormModal from "../EventFormModal";

/** 공연장 검색 새 창이 보내는 postMessage 를 흉내낸다. */
function pick(data: unknown, origin: string) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data, origin }));
  });
}

test("검색 버튼이 공연장 검색 창을 연다", async () => {
  const user = userEvent.setup();
  const open = jest.fn();
  window.open = open as unknown as typeof window.open;

  render(<EventFormModal open event={null} onSubmit={jest.fn()} onCancel={jest.fn()} />);
  await user.click(screen.getByRole("button", { name: "검색" }));

  expect(open).toHaveBeenCalledWith(
    "/admin/venues/search",
    "venue-search",
    expect.stringContaining("width="),
  );
});

test("같은 origin 의 venue-picked 메시지만 폼에 반영된다", async () => {
  render(<EventFormModal open event={null} onSubmit={jest.fn()} onCancel={jest.fn()} />);
  expect(screen.getByText("선택되지 않음")).toBeInTheDocument();

  pick({ type: "venue-picked", seq: 7, name: "올림픽홀" }, window.location.origin);
  expect(await screen.findByText("올림픽홀")).toBeInTheDocument();

  // 다른 origin 은 무시 — 표시가 바뀌지 않는다
  pick({ type: "venue-picked", seq: 9, name: "가짜홀" }, "https://evil.example");
  expect(screen.queryByText("가짜홀")).not.toBeInTheDocument();
  expect(screen.getByText("올림픽홀")).toBeInTheDocument();
});

test("저장에 성공해 닫은 뒤 다시 열면 저장·취소 버튼이 활성화돼 있다", async () => {
  const user = userEvent.setup();
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const editing = {
    title: "공연",
    content: null,
    eventType: "CONCERT",
    eventDate: "2026-12-24T19:00:00",
    ticketingDate: "2026-12-01T10:00:00",
    venueSeq: 1,
    venueName: "올림픽홀",
    maxSeatsPerPerson: 4,
  } as unknown as Parameters<typeof EventFormModal>[0]["event"];
  const props = { event: editing, onSubmit, onCancel: jest.fn() };
  const { rerender } = render(<EventFormModal open {...props} />);

  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(onSubmit).toHaveBeenCalledTimes(1);

  rerender(<EventFormModal open={false} {...props} />);
  rerender(<EventFormModal open {...props} />);

  expect(screen.getByRole("button", { name: "저장" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "취소" })).toBeEnabled();
});

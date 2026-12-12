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
    ticketingCloseDate: "2026-12-24T18:30:00",
    refundCloseDate: "2026-12-24T18:30:00",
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

describe("예매 마감·취소 마감", () => {
  const editing = {
    title: "공연",
    content: null,
    eventType: "CONCERT",
    eventDate: "2026-12-24T19:00:00",
    ticketingDate: "2026-12-01T10:00:00",
    ticketingCloseDate: "2026-12-23T23:59:00",
    refundCloseDate: "2026-12-22T12:00:00",
    venueSeq: 1,
    venueName: "올림픽홀",
    maxSeatsPerPerson: 4,
  } as unknown as Parameters<typeof EventFormModal>[0]["event"];

  const showInput = () => screen.getByLabelText("공연 일시");
  const ticketingClose = () => screen.getByLabelText("예매 마감");
  const refundClose = () => screen.getByLabelText("취소 마감");

  async function setShow(user: ReturnType<typeof userEvent.setup>, value: string) {
    await user.clear(showInput());
    if (value) await user.type(showInput(), value);
  }

  test("공연 일시를 입력하면 두 마감이 30분 전으로 채워진다", async () => {
    const user = userEvent.setup();
    render(<EventFormModal open event={null} onSubmit={jest.fn()} onCancel={jest.fn()} />);

    await setShow(user, "2026-12-24T19:00");

    expect(ticketingClose()).toHaveValue("2026-12-24T18:30");
    expect(refundClose()).toHaveValue("2026-12-24T18:30");
  });

  test("직접 고친 마감도 공연 일시를 바꾸면 덮어쓴다", async () => {
    const user = userEvent.setup();
    render(<EventFormModal open event={null} onSubmit={jest.fn()} onCancel={jest.fn()} />);
    await setShow(user, "2026-12-24T19:00");
    await user.clear(ticketingClose());
    await user.type(ticketingClose(), "2026-12-23T23:59");
    expect(ticketingClose()).toHaveValue("2026-12-23T23:59");

    await setShow(user, "2026-12-24T20:00");

    expect(ticketingClose()).toHaveValue("2026-12-24T19:30");
    expect(refundClose()).toHaveValue("2026-12-24T19:30");
  });

  test("자정을 넘겨 전날로 계산한다", async () => {
    const user = userEvent.setup();
    render(<EventFormModal open event={null} onSubmit={jest.fn()} onCancel={jest.fn()} />);

    await setShow(user, "2026-12-25T00:10");

    expect(ticketingClose()).toHaveValue("2026-12-24T23:40");
  });

  test("수정 모달은 저장된 마감으로 시작하고 그대로 전송한다", async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<EventFormModal open event={editing} onSubmit={onSubmit} onCancel={jest.fn()} />);

    expect(ticketingClose()).toHaveValue("2026-12-23T23:59");
    expect(refundClose()).toHaveValue("2026-12-22T12:00");
    await user.click(screen.getByRole("button", { name: "저장" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ ticketingCloseDate: "2026-12-23T23:59", refundCloseDate: "2026-12-22T12:00" }),
    );
  });

  test("공연 일시를 지우면 마감은 그대로다", async () => {
    const user = userEvent.setup();
    render(<EventFormModal open event={editing} onSubmit={jest.fn()} onCancel={jest.fn()} />);

    await setShow(user, "");

    expect(ticketingClose()).toHaveValue("2026-12-23T23:59");
    expect(refundClose()).toHaveValue("2026-12-22T12:00");
  });

  test("저장 실패 시 서버 사유를 보여 준다", async () => {
    const user = userEvent.setup();
    const onSubmit = jest
      .fn()
      .mockRejectedValue({ response: { data: { detail: "취소 마감은 공연 시작보다 앞서야 합니다." } } });
    render(<EventFormModal open event={editing} onSubmit={onSubmit} onCancel={jest.fn()} />);

    await user.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText("취소 마감은 공연 시작보다 앞서야 합니다.")).toBeInTheDocument();
  });

  test("마감이 비면 필수 오류", async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();
    render(<EventFormModal open event={editing} onSubmit={onSubmit} onCancel={jest.fn()} />);

    await user.clear(refundClose());
    await user.click(screen.getByRole("button", { name: "저장" }));

    expect(screen.getByText("제목, 유형, 일시, 공연장은 필수입니다.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

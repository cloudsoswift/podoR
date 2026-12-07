import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Toast from "../Toast";

afterEach(() => {
  jest.useRealTimers();
});

test("성공_알림은_5초_뒤_스스로_닫힌다", () => {
  jest.useFakeTimers();
  const onClose = jest.fn();
  render(<Toast message="해결됨" tone="success" onClose={onClose} />);

  expect(screen.getByRole("status")).toHaveTextContent("해결됨");
  act(() => jest.advanceTimersByTime(4999));
  expect(onClose).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("오류_알림은_스스로_닫히지_않는다", () => {
  jest.useFakeTimers();
  const onClose = jest.fn();
  render(<Toast message="이미 처리된 항목입니다." tone="error" onClose={onClose} />);

  expect(screen.getByRole("alert")).toHaveTextContent("이미 처리된 항목입니다.");
  act(() => jest.advanceTimersByTime(60000));
  expect(onClose).not.toHaveBeenCalled();
});

test("닫기_버튼을_누르면_닫힌다", async () => {
  const onClose = jest.fn();
  render(<Toast message="해결됨" tone="success" onClose={onClose} />);

  await userEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

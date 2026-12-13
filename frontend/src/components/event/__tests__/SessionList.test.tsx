import { act, render, screen } from "@testing-library/react";
import { EventItem } from "@/lib/api/events";
import { useAuthStore } from "@/store/authStore";
import SessionList from "../SessionList";

const NOW = Date.parse("2026-09-15T10:00:00Z");

const session = (eventId: string, ticketingInMs: number, closeInMs = 30 * 24 * 3600_000): EventItem => ({
  seq: 1,
  eventId,
  seriesId: "S1",
  title: "공연",
  content: null,
  eventType: "POP",
  eventDate: "2026-10-03T19:00:00",
  ticketingDate: new Date(NOW + ticketingInMs).toISOString(),
  ticketingCloseDate: new Date(NOW + closeInMs).toISOString(),
  refundCloseDate: "2026-10-03T18:30:00",
  streamStatus: null,
  createdDate: "2026-09-01T00:00:00",
  venueSeq: 1,
  venueName: "공연장",
  hostSeq: 1,
  hostNickname: "host",
});

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ["queueMicrotask", "nextTick"] });
  useAuthStore.getState().clearAuth();
});

afterEach(() => {
  jest.useRealTimers();
});

test("오픈 전에는 링크 없이 남은 시간을 보여주고, 오픈 시각이 되면 예매하기 링크가 된다", () => {
  useAuthStore.getState().setAccessToken("T");

  render(<SessionList sessions={[session("E1", 5000)]} />);

  expect(screen.getByText("예매 오픈까지 00:05")).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();

  act(() => {
    jest.advanceTimersByTime(5000);
  });

  // 자동으로 이동하지는 않는다 — 버튼만 활성화된다
  expect(screen.getByRole("link", { name: /예매하기/ })).toHaveAttribute("href", "/events/E1/seats");
});

test("로그인하지 않았으면 로그인 후 좌석으로 돌아오는 링크가 된다", () => {
  render(<SessionList sessions={[session("E1", -1000)]} />);

  expect(screen.getByRole("link", { name: /예매하기/ })).toHaveAttribute(
    "href",
    "/login?redirect=%2Fevents%2FE1%2Fseats",
  );
});

test("관람_가능_회차에만_관람하기_링크", () => {
  useAuthStore.getState().setAccessToken("T");

  render(
    <SessionList sessions={[session("E1", -1000), session("E2", -1000)]} watchableIds={new Set(["E2"])} />,
  );

  const links = screen.getAllByRole("link", { name: /관람하기/ });
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveAttribute("href", "/events/E2/stream");
  expect(screen.getAllByRole("link", { name: /예매하기/ })).toHaveLength(2);
});

test("회차가 없으면 안내 문구를 보여준다", () => {
  render(<SessionList sessions={[]} />);

  expect(screen.getByText("회차 정보가 없습니다.")).toBeInTheDocument();
});

test("마감된 회차는 예매 마감으로 비활성", () => {
  useAuthStore.getState().setAccessToken("T");

  render(<SessionList sessions={[session("E1", -86_400_000, -1000)]} />);

  expect(screen.getByText("예매 마감")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /예매하기/ })).not.toBeInTheDocument();
  expect(screen.getByText("예매 마감").closest("[aria-disabled]")).toHaveAttribute("aria-disabled", "true");
});

test("마감 시각이 되면 예매하기가 예매 마감으로 바뀐다", () => {
  useAuthStore.getState().setAccessToken("T");

  render(<SessionList sessions={[session("E1", -86_400_000, 5000)]} />);
  expect(screen.getByRole("link", { name: /예매하기/ })).toBeInTheDocument();

  act(() => {
    jest.advanceTimersByTime(5000);
  });

  expect(screen.getByText("예매 마감")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /예매하기/ })).not.toBeInTheDocument();
});

test("마감된 회차도 관람하기는 보인다", () => {
  useAuthStore.getState().setAccessToken("T");

  render(<SessionList sessions={[session("E1", -86_400_000, -1000)]} watchableIds={new Set(["E1"])} />);

  expect(screen.getByRole("link", { name: /관람하기/ })).toHaveAttribute("href", "/events/E1/stream");
});

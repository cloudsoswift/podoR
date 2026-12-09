import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import { useSeatViewPolling } from "../useSeatViewPolling";

const VIP = { name: "VIP", price: 150000, color: "#e11d48" };

test("스냅샷의 grades 를 쓰고, 증분 응답의 grades 로 교체한다", async () => {
  server.use(
    http.get(`${BASE_URL}/events/E1/seat-view`, () =>
      HttpResponse.json({ eventId: "E1", cursor: 1, layoutJson: null, seats: [], heldSeats: [], grades: [VIP] }),
    ),
    http.get(`${BASE_URL}/events/E1/seat-view/changes`, () =>
      HttpResponse.json({ cursor: 1, seats: [], heldSeats: [], grades: [{ ...VIP, color: "#059669" }] }),
    ),
  );
  const { result } = renderHook(() => useSeatViewPolling("E1", undefined, 300));
  await waitFor(() => expect(result.current.grades).toEqual([VIP]));
  await waitFor(() => expect(result.current.grades[0].color).toBe("#059669"));
});

test("grades 가 없는 응답(옛 캐시)이면 빈 목록 또는 이전 값을 유지한다", async () => {
  server.use(
    http.get(`${BASE_URL}/events/E1/seat-view`, () =>
      HttpResponse.json({ eventId: "E1", cursor: 1, layoutJson: null, seats: [], heldSeats: [] }),
    ),
    http.get(`${BASE_URL}/events/E1/seat-view/changes`, () =>
      HttpResponse.json({ cursor: 1, seats: [], heldSeats: [] }),
    ),
  );
  const { result } = renderHook(() => useSeatViewPolling("E1", undefined, 10));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.grades).toEqual([]);
});

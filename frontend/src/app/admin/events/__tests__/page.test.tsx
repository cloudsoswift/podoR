import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import AdminEventsPage from "../page";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const event = {
  eventId: "E1",
  title: "봄 콘서트",
  eventType: "CONCERT",
  venueName: "공연장",
  hostNickname: "호스트",
  eventDate: "2026-12-30T19:00:00",
  streamStatus: null,
};

test("삭제가 실패하면 확인 창을 닫고, 표는 그대로 둔 채 실패를 알린다", async () => {
  server.use(
    http.get(`${BASE_URL}/events`, () =>
      HttpResponse.json({ content: [event], totalPages: 1, number: 0, size: 10, totalElements: 1, first: true, last: true }),
    ),
    http.delete(`${BASE_URL}/events/E1`, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();
  render(<AdminEventsPage />);
  await screen.findByText("봄 콘서트");

  await user.click(screen.getByRole("button", { name: "삭제" }));
  await user.click(screen.getAllByRole("button", { name: "삭제" }).at(-1)!);

  expect(await screen.findByText("삭제에 실패했습니다.")).toBeInTheDocument();
  expect(screen.getByText("봄 콘서트")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText(/이벤트를 삭제하시겠습니까/)).not.toBeInTheDocument());
});

test("삭제 실패 알림은 쪽을 옮기거나 검색하면 사라진다", async () => {
  server.use(
    http.get(`${BASE_URL}/events`, ({ request }) => {
      const p = Number(new URL(request.url).searchParams.get("page"));
      return HttpResponse.json({
        content: [{ ...event, title: `공연${p}` }],
        totalPages: 2,
        number: p,
        size: 10,
        totalElements: 2,
        first: p === 0,
        last: p === 1,
      });
    }),
    http.delete(`${BASE_URL}/events/E1`, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();
  render(<AdminEventsPage />);
  await screen.findByText("공연0");

  const failDelete = async () => {
    await user.click(screen.getByRole("button", { name: "삭제" }));
    await user.click(screen.getAllByRole("button", { name: "삭제" }).at(-1)!);
    await screen.findByText("삭제에 실패했습니다.");
  };

  await failDelete();
  await user.click(screen.getByRole("button", { name: "다음" }));
  await screen.findByText("공연1");
  expect(screen.queryByText("삭제에 실패했습니다.")).not.toBeInTheDocument();

  await failDelete();
  await user.type(screen.getByPlaceholderText("제목 검색"), "공연{Enter}");
  await waitFor(() => expect(screen.queryByText("삭제에 실패했습니다.")).not.toBeInTheDocument());
});

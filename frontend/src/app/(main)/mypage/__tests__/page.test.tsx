import { render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import MyPage from "../page";

test("예매 내역 목록의 예매 항목은 마이페이지 아래 상세 주소로 연결된다", async () => {
  server.use(
    http.get(`${BASE_URL}/users/mytickets`, () =>
      HttpResponse.json([
        {
          eventId: "E1",
          orderNumber: "O1",
          eventTitle: "봄 콘서트",
          venueName: "올림픽홀",
          eventDate: "2026-11-01T19:00:00",
          orderedAt: "2026-10-01T10:00:00",
          status: "PAID",
          totalPrice: 30000,
          seatCount: 3,
        },
      ]),
    ),
  );

  render(<MyPage />);

  const link = await screen.findByRole("link", { name: /봄 콘서트/ });
  expect(link).toHaveAttribute("href", "/mypage/bookings/O1");
});

import { render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import EventsBrowsePage from "../page";

test("목록 조회가 실패하면 오류만 보여주고 빈 목록 문구는 숨긴다", async () => {
  server.use(http.get(`${BASE_URL}/events/series-summary`, () => new HttpResponse(null, { status: 500 })));
  render(<EventsBrowsePage />);

  expect(await screen.findByText("공연 목록을 불러오지 못했습니다.")).toBeInTheDocument();
  expect(screen.queryByText("등록된 공연이 없습니다.")).not.toBeInTheDocument();
});

test("공연이 없으면 빈 목록 문구를 보여준다", async () => {
  server.use(
    http.get(`${BASE_URL}/events/series-summary`, () =>
      HttpResponse.json({ content: [], totalPages: 0, number: 0, size: 50, totalElements: 0, first: true, last: true }),
    ),
  );
  render(<EventsBrowsePage />);

  expect(await screen.findByText("등록된 공연이 없습니다.")).toBeInTheDocument();
});

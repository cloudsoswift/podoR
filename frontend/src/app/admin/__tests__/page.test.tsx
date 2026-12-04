import { act, render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import AdminOverviewPage from "../page";

function total(n: number) {
  return { content: [], totalElements: n, totalPages: 1, number: 0, size: 1, first: true, last: true };
}

function stub(unresolved: number) {
  const compensationStatuses: (string | null)[] = [];
  server.use(
    http.get(`${BASE_URL}/admin/users`, () => HttpResponse.json(total(5))),
    http.get(`${BASE_URL}/venues`, () => HttpResponse.json(total(3))),
    http.get(`${BASE_URL}/events`, () => HttpResponse.json(total(7))),
    http.get(`${BASE_URL}/admin/payment-compensations`, ({ request }) => {
      compensationStatuses.push(new URL(request.url).searchParams.get("status"));
      return HttpResponse.json(total(unresolved));
    }),
  );
  return compensationStatuses;
}

async function renderPage() {
  await act(async () => {
    render(<AdminOverviewPage />);
  });
}

test("미해결_결제_실패_카드는_개수와_링크를_보여준다", async () => {
  const statuses = stub(2);
  await renderPage();

  const label = await screen.findByText("미해결 결제 실패");
  const card = label.closest("a");
  expect(card).toHaveAttribute("href", "/admin/payment-compensations");
  expect(card).toHaveTextContent("2");
  expect(statuses).toEqual(["UNRESOLVED"]);
  expect(screen.getByText("7")).toBeInTheDocument();
});

test("미해결이_있으면_카드를_강조한다", async () => {
  stub(2);
  await renderPage();
  const value = await screen.findByText("2");
  expect(value).toHaveClass("text-red-600");
});

test("미해결이_없으면_강조하지_않는다", async () => {
  stub(0);
  await renderPage();
  const label = await screen.findByText("미해결 결제 실패");
  expect(label.closest("a")).toHaveTextContent("0");
  expect(label.closest("a")?.querySelector(".text-red-600")).toBeNull();
});

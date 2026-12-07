import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import PaymentCompensationsPage from "../page";
import { PaymentCompensation } from "@/lib/api/adminPaymentCompensations";

const unresolved: PaymentCompensation = {
  seq: 1,
  orderNumber: "N20261204-01",
  paymentKey: "pk-1",
  amount: 30000,
  status: "UNRESOLVED",
  attempts: 4,
  lastErrorCode: "PROVIDER_ERROR",
  lastErrorMessage: "일시적인 오류",
  createdAt: "2026-12-04T14:02:00",
  resolvedAt: null,
  resolution: null,
  resolvedBy: null,
  memo: null,
};

const resolved: PaymentCompensation = {
  ...unresolved,
  seq: 2,
  orderNumber: "N20261204-02",
  status: "RESOLVED",
  resolvedAt: "2026-12-04T15:00:00",
  resolution: "MANUAL",
  resolvedBy: 9,
  memo: "콘솔 환불",
};

function page<T>(content: T[]) {
  return { content, totalElements: content.length, totalPages: 1, number: 0, size: 20, first: true, last: true };
}

/** 목록 요청의 status 쿼리를 기록하고, 상태별로 다른 목록을 준다. */
function stub() {
  const listStatuses: (string | null)[] = [];
  const retries: number[] = [];
  const resolveBodies: unknown[] = [];
  server.use(
    http.get(`${BASE_URL}/admin/payment-compensations`, ({ request }) => {
      const status = new URL(request.url).searchParams.get("status");
      listStatuses.push(status);
      return HttpResponse.json(page(status === "RESOLVED" ? [resolved] : [unresolved]));
    }),
    http.post(`${BASE_URL}/admin/payment-compensations/1/retry`, () => {
      retries.push(1);
      return HttpResponse.json({ ...unresolved, status: "RESOLVED", resolution: "ADMIN_RETRY" });
    }),
    http.post(`${BASE_URL}/admin/payment-compensations/1/resolve`, async ({ request }) => {
      resolveBodies.push(await request.json());
      return HttpResponse.json({ ...unresolved, status: "RESOLVED", resolution: "MANUAL" });
    }),
  );
  return { listStatuses, retries, resolveBodies };
}

async function renderPage() {
  await act(async () => {
    render(<PaymentCompensationsPage />);
  });
  await screen.findByText("N20261204-01");
}

afterEach(() => {
  jest.restoreAllMocks();
});

test("기본으로_미해결_목록을_보여준다", async () => {
  const { listStatuses } = stub();
  await renderPage();

  expect(screen.getByRole("heading", { name: "결제 실패 처리" })).toBeInTheDocument();
  expect(listStatuses).toEqual(["UNRESOLVED"]);
  expect(screen.getByText("30,000원")).toBeInTheDocument();
  expect(screen.getByText("PROVIDER_ERROR", { exact: false })).toBeInTheDocument();
  expect(screen.getAllByText("미해결").length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "재시도" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "해결 처리" })).toBeInTheDocument();
});

test("재시도를_누르면_POST_후_목록을_다시_불러온다", async () => {
  const { listStatuses, retries } = stub();
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "재시도" }));

  await waitFor(() => expect(listStatuses).toHaveLength(2));
  expect(retries).toEqual([1]);
});

test("해결_처리는_메모와_함께_보내고_프롬프트를_취소하면_보내지_않는다", async () => {
  const { resolveBodies, listStatuses } = stub();
  const prompt = jest.spyOn(window, "prompt").mockReturnValueOnce(null).mockReturnValueOnce("콘솔 환불");
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "해결 처리" }));
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(resolveBodies).toEqual([]);

  await userEvent.click(screen.getByRole("button", { name: "해결 처리" }));
  await waitFor(() => expect(resolveBodies).toEqual([{ memo: "콘솔 환불" }]));
  await waitFor(() => expect(listStatuses).toHaveLength(2));
});

test("해결_처리에서_메모를_비우면_메모_없이_보낸다", async () => {
  const { resolveBodies } = stub();
  jest.spyOn(window, "prompt").mockReturnValueOnce("  ");
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "해결 처리" }));

  await waitFor(() => expect(resolveBodies).toEqual([{ memo: null }]));
});

test("해결된_항목은_방법을_보여주고_버튼이_없다", async () => {
  const { listStatuses } = stub();
  await renderPage();

  await userEvent.selectOptions(screen.getByLabelText("상태"), "해결됨");

  expect(await screen.findByText("N20261204-02")).toBeInTheDocument();
  expect(listStatuses).toEqual(["UNRESOLVED", "RESOLVED"]);
  expect(screen.getByText("수동 처리", { exact: false })).toBeInTheDocument();
  expect(screen.getByText("콘솔 환불", { exact: false })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "재시도" })).not.toBeInTheDocument();
});

test("처리_실패는_사유를_보여준다", async () => {
  stub();
  server.use(
    http.post(`${BASE_URL}/admin/payment-compensations/1/retry`, () =>
      HttpResponse.json({ detail: "자동 재시도가 진행 중입니다. 잠시 후 다시 확인해 주세요." }, { status: 409 }),
    ),
  );
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "재시도" }));

  expect(await screen.findByText("자동 재시도가 진행 중입니다. 잠시 후 다시 확인해 주세요.")).toBeInTheDocument();
});

test("목록이_비면_안내를_보여준다", async () => {
  server.use(http.get(`${BASE_URL}/admin/payment-compensations`, () => HttpResponse.json(page([]))));
  await act(async () => {
    render(<PaymentCompensationsPage />);
  });

  expect(await screen.findByText("처리할 항목이 없습니다.")).toBeInTheDocument();
});

test("재시도_결과를_안내한다_성공이면_해결_방법_실패면_사유", async () => {
  stub();
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "재시도" }));
  expect(await screen.findByText("해결됨 — 관리자 재시도")).toBeInTheDocument();

  server.use(
    http.post(`${BASE_URL}/admin/payment-compensations/1/retry`, () =>
      HttpResponse.json({ ...unresolved, attempts: 5, lastErrorCode: "PROVIDER_ERROR" }),
    ),
  );
  await userEvent.click(await screen.findByRole("button", { name: "재시도" }));
  expect(await screen.findByText("재시도에 실패했습니다 (PROVIDER_ERROR). 미해결로 남습니다.")).toBeInTheDocument();
});

test("주문이_결제완료라_환불하지_않은_건은_그렇게_보여준다", async () => {
  server.use(
    http.get(`${BASE_URL}/admin/payment-compensations`, () =>
      HttpResponse.json(page([{ ...resolved, resolution: "ORDER_PAID", memo: null }])),
    ),
  );
  await act(async () => {
    render(<PaymentCompensationsPage />);
  });

  expect(await screen.findByText("주문 결제 완료(환불 불필요)", { exact: false })).toBeInTheDocument();
});

test("새로고침을_누르면_같은_필터로_목록을_다시_불러온다", async () => {
  const { listStatuses } = stub();
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "새로고침" }));

  await waitFor(() => expect(listStatuses).toEqual(["UNRESOLVED", "UNRESOLVED"]));
});

test("처리_결과_알림은_닫기로_지울_수_있다", async () => {
  stub();
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "재시도" }));
  expect(await screen.findByText("해결됨 — 관리자 재시도")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
  expect(screen.queryByText("해결됨 — 관리자 재시도")).not.toBeInTheDocument();
});

test("필터를_바꾸거나_새로고침하면_알림이_사라진다", async () => {
  stub();
  server.use(
    http.post(`${BASE_URL}/admin/payment-compensations/1/retry`, () =>
      HttpResponse.json({ detail: "자동 재시도가 진행 중입니다. 잠시 후 다시 확인해 주세요." }, { status: 409 }),
    ),
  );
  await renderPage();

  await userEvent.click(screen.getByRole("button", { name: "재시도" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("자동 재시도가 진행 중입니다");
  await userEvent.click(screen.getByRole("button", { name: "새로고침" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  await userEvent.click(await screen.findByRole("button", { name: "재시도" }));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("상태"), "전체");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

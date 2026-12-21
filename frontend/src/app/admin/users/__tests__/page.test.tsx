import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { BASE_URL } from "@/mocks/handlers";
import AdminUsersPage from "../page";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const u = (seq: number, nickname: string) => ({
  seq,
  email: `${nickname}@t.com`,
  nickname,
  role: "USER",
  provider: "KAKAO",
  createdAt: "2026-12-01T00:00:00",
});
const pageOf = (content: unknown[], totalPages: number, number = 0) => ({
  content,
  totalPages,
  number,
  size: 10,
  totalElements: content.length,
  first: number === 0,
  last: true,
});

async function deleteRow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "삭제" }));
  // 확인 창의 삭제 버튼
  await user.click(screen.getAllByRole("button", { name: "삭제" }).at(-1)!);
}

test("마지막 쪽의 마지막 사용자를 지우면 앞쪽을 보여준다", async () => {
  let deleted = false;
  server.use(
    http.get(`${BASE_URL}/admin/users`, ({ request }) => {
      const p = Number(new URL(request.url).searchParams.get("page"));
      if (p === 0) return HttpResponse.json(pageOf([u(1, "첫쪽")], deleted ? 1 : 2));
      return HttpResponse.json(pageOf(deleted ? [] : [u(2, "둘째쪽")], deleted ? 1 : 2, p));
    }),
    http.delete(`${BASE_URL}/admin/users/2`, () => {
      deleted = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  render(<AdminUsersPage />);
  await screen.findByText("첫쪽");
  await user.click(screen.getByRole("button", { name: "다음" }));
  await screen.findByText("둘째쪽");

  await deleteRow(user);

  expect(await screen.findByText("첫쪽")).toBeInTheDocument();
  expect(screen.queryByText("사용자가 없습니다.")).not.toBeInTheDocument();
});

test("삭제가 실패하면 확인 창을 닫고, 표는 그대로 둔 채 실패를 알린다", async () => {
  server.use(
    http.get(`${BASE_URL}/admin/users`, () => HttpResponse.json(pageOf([u(1, "회원1")], 1))),
    http.delete(`${BASE_URL}/admin/users/1`, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();
  render(<AdminUsersPage />);
  await screen.findByText("회원1");

  await deleteRow(user);

  expect(await screen.findByText("삭제에 실패했습니다.")).toBeInTheDocument();
  expect(screen.getByText("회원1")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText(/사용자를 삭제하시겠습니까/)).not.toBeInTheDocument());
});

test("검색하면 1쪽부터 검색 결과를 보여준다", async () => {
  const requests: [string | null, string | null][] = [];
  server.use(
    http.get(`${BASE_URL}/admin/users`, ({ request }) => {
      const q = new URL(request.url).searchParams;
      requests.push([q.get("keyword"), q.get("page")]);
      return HttpResponse.json(pageOf([u(1, q.get("keyword") ? "검색결과" : "전체")], 3, Number(q.get("page"))));
    }),
  );
  const user = userEvent.setup();
  render(<AdminUsersPage />);
  await screen.findByText("전체");
  await user.click(screen.getByRole("button", { name: "다음" }));
  await screen.findByText("2 / 3");

  await user.type(screen.getByPlaceholderText("이메일 / 닉네임 검색"), "검색{Enter}");

  expect(await screen.findByText("검색결과")).toBeInTheDocument();
  expect(screen.getByText("1 / 3")).toBeInTheDocument();
  expect(requests).toEqual([
    [null, "0"],
    [null, "1"],
    ["검색", "0"],
  ]);
});

test("삭제 실패 알림은 검색하거나 쪽을 옮기면 사라진다", async () => {
  server.use(
    http.get(`${BASE_URL}/admin/users`, ({ request }) => {
      const p = Number(new URL(request.url).searchParams.get("page"));
      return HttpResponse.json(pageOf([u(1, `회원${p}`)], 2, p));
    }),
    http.delete(`${BASE_URL}/admin/users/1`, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();
  render(<AdminUsersPage />);
  await screen.findByText("회원0");

  await deleteRow(user);
  await screen.findByText("삭제에 실패했습니다.");
  await user.click(screen.getByRole("button", { name: "다음" }));
  await screen.findByText("회원1");
  expect(screen.queryByText("삭제에 실패했습니다.")).not.toBeInTheDocument();

  await deleteRow(user);
  await screen.findByText("삭제에 실패했습니다.");
  await user.type(screen.getByPlaceholderText("이메일 / 닉네임 검색"), "회원{Enter}");
  await waitFor(() => expect(screen.queryByText("삭제에 실패했습니다.")).not.toBeInTheDocument());
});

import { act, renderHook, waitFor } from "@testing-library/react";
import { usePagedList } from "../usePagedList";
import { Page } from "@/lib/api/types";

const pageOf = <T,>(content: T[], totalPages: number, number = 0): Page<T> => ({
  content, totalPages, number, size: 10, totalElements: content.length, first: number === 0, last: true,
});

/** 호출마다 직접 끝낼 수 있는 요청 */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const MSG = "목록을 불러오지 못했습니다.";

test("받은 쪽의 행과 전체 쪽 수를 돌려준다", async () => {
  const { result } = renderHook(() => usePagedList(async () => pageOf(["a", "b"], 3), { errorMessage: MSG }));
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.rows).toEqual(["a", "b"]);
  expect(result.current.totalPages).toBe(3);
  expect(result.current.error).toBeNull();
});

test("조회가 실패하면 오류 문구를 돌려준다", async () => {
  const { result } = renderHook(() => usePagedList(() => Promise.reject(new Error("x")), { errorMessage: MSG }));
  await waitFor(() => expect(result.current.error).toBe(MSG));
  expect(result.current.loading).toBe(false);
});

test("늦게 온 이전 요청의 응답은 버린다", async () => {
  const calls: { key: string; d: ReturnType<typeof deferred<Page<string>>> }[] = [];
  const { result, rerender } = renderHook(
    ({ key }) =>
      usePagedList(
        () => {
          const d = deferred<Page<string>>();
          calls.push({ key, d });
          return d.promise;
        },
        { key, errorMessage: MSG },
      ),
    { initialProps: { key: "" } },
  );
  rerender({ key: "검색" });
  await waitFor(() => expect(calls).toHaveLength(2));

  await act(async () => calls[1].d.resolve(pageOf(["검색결과"], 1)));
  await act(async () => calls[0].d.resolve(pageOf(["처음목록"], 1)));

  expect(result.current.rows).toEqual(["검색결과"]);
  expect(result.current.loading).toBe(false);
});

test("늦게 온 이전 요청이 실패해도 지금 화면을 바꾸지 않는다", async () => {
  const calls: ReturnType<typeof deferred<Page<string>>>[] = [];
  const { result, rerender } = renderHook(
    ({ key }) =>
      usePagedList(
        () => {
          const d = deferred<Page<string>>();
          calls.push(d);
          return d.promise;
        },
        { key, errorMessage: MSG },
      ),
    { initialProps: { key: "" } },
  );
  rerender({ key: "검색" });
  await waitFor(() => expect(calls).toHaveLength(2));

  await act(async () => calls[1].resolve(pageOf(["검색결과"], 1)));
  await act(async () => calls[0].reject(new Error("늦은 실패")));

  expect(result.current.error).toBeNull();
  expect(result.current.rows).toEqual(["검색결과"]);
});

test("key 가 바뀌면 0쪽으로 돌아가고 요청은 한 번만 보낸다", async () => {
  const pages: [string, number][] = [];
  const { result, rerender } = renderHook(
    ({ key }) =>
      usePagedList(
        async (page) => {
          pages.push([key, page]);
          return pageOf([`${key}${page}`], 5, page);
        },
        { key, errorMessage: MSG },
      ),
    { initialProps: { key: "" } },
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.setPage(2));
  await waitFor(() => expect(result.current.rows).toEqual(["2"]));

  rerender({ key: "검색" });
  await waitFor(() => expect(result.current.rows).toEqual(["검색0"]));
  expect(result.current.page).toBe(0);
  expect(pages).toEqual([["", 0], ["", 2], ["검색", 0]]);
});

test("매 렌더 새 함수를 넘겨도 다시 불러오지 않는다", async () => {
  let count = 0;
  const { result, rerender } = renderHook(() =>
    usePagedList(async () => {
      count++;
      return pageOf(["a"], 1);
    }, { errorMessage: MSG }),
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  rerender();
  rerender();
  await act(async () => {});
  expect(count).toBe(1);
});

test("0쪽이 아닌 빈 쪽을 받으면 남아 있는 마지막 쪽을 불러온다", async () => {
  let total = 3;
  const requested: number[] = [];
  const { result } = renderHook(() =>
    usePagedList(async (page) => {
      requested.push(page);
      return page < total ? pageOf([`p${page}`], total, page) : pageOf([], total, page);
    }, { errorMessage: MSG }),
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.setPage(2));
  await waitFor(() => expect(result.current.rows).toEqual(["p2"]));

  total = 2; // 2쪽의 마지막 행이 지워짐
  await act(() => result.current.reload());
  await waitFor(() => expect(result.current.rows).toEqual(["p1"]));
  expect(result.current.page).toBe(1);
  expect(requested).toEqual([0, 2, 2, 1]);
});

test("서버가 전체 쪽 수를 그대로 줘도 빈 쪽 이동은 0쪽에서 멈춘다", async () => {
  const requested: number[] = [];
  const { result } = renderHook(() =>
    usePagedList(async (page) => {
      requested.push(page);
      return pageOf([], 9, page);
    }, { errorMessage: MSG }),
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.setPage(2));
  await waitFor(() => expect(result.current.page).toBe(0));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(requested).toEqual([0, 2, 1, 0]);
  expect(result.current.rows).toEqual([]);
});

test("reload 는 만들어진 때가 아니라 부른 때의 쪽을 불러온다", async () => {
  const requested: number[] = [];
  const { result } = renderHook(() =>
    usePagedList(
      async (p) => {
        requested.push(p);
        return pageOf([`p${p}`], 5, p);
      },
      { errorMessage: MSG },
    ),
  );
  await waitFor(() => expect(result.current.rows).toEqual(["p0"]));
  // 재시도 버튼을 누른 렌더의 reload 를 붙잡아 둔다
  const reloadFromClick = result.current.reload;

  act(() => result.current.setPage(2));
  await waitFor(() => expect(result.current.rows).toEqual(["p2"]));

  await act(async () => {
    await reloadFromClick();
  });

  expect(requested).toEqual([0, 2, 2]);
  expect(result.current.page).toBe(2);
  expect(result.current.rows).toEqual(["p2"]);
});

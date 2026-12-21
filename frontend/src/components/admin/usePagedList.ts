import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Page } from "@/lib/api/types";

interface Options {
  /** 검색어·필터 등 조회 조건. 바뀌면 0쪽으로 돌아가 다시 불러온다. */
  key?: string;
  /** 조회 실패 시 error 로 돌려줄 문구 */
  errorMessage: string;
}

/**
 * 관리자 목록의 쪽 단위 조회 상태(행·쪽·로딩·오류).
 * - 마지막으로 보낸 요청의 응답만 반영한다(늦게 온 이전 응답은 버림).
 * - 0쪽이 아닌데 빈 쪽을 받으면(마지막 쪽의 마지막 행 삭제 등) 남아 있는 앞쪽을 불러온다.
 * - fetchPage 는 최신 것을 쓰되, 다시 불러오는 조건은 key 와 page 뿐이다(매 렌더 새 함수여도 된다).
 */
export function usePagedList<T>(fetchPage: (page: number) => Promise<Page<T>>, { key = "", errorMessage }: Options) {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<T[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 조건이 바뀐 렌더에서 바로 0쪽으로 맞춘다(효과에서 하면 이전 쪽으로 한 번 더 불러온다).
  const [prevKey, setPrevKey] = useState(key);
  if (prevKey !== key) {
    setPrevKey(key);
    setPage(0);
  }

  const fetchRef = useRef(fetchPage);
  // 비동기 작업이 끝난 뒤 부르는 reload 도 그때의 쪽을 불러오도록 지금 쪽을 따로 둔다.
  const pageRef = useRef(page);
  useLayoutEffect(() => {
    fetchRef.current = fetchPage;
    pageRef.current = page;
  });
  const latest = useRef(0);

  const load = useCallback(async (page: number) => {
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRef.current(page);
      if (id !== latest.current) return;
      if (data.content.length === 0 && page > 0) {
        // 항상 앞쪽으로만 가므로 서버가 쪽 수를 그대로 줘도 0쪽에서 멈춘다.
        setPage(Math.max(0, Math.min(page - 1, data.totalPages - 1)));
        return;
      }
      setRows(data.content);
      setTotalPages(data.totalPages);
      setLoading(false);
    } catch {
      if (id !== latest.current) return;
      setError(errorMessage);
      setLoading(false);
    }
  }, [errorMessage]);

  // key 가 바뀌면 같은 쪽이어도 다시 불러온다.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load(page);
  }, [load, page, key]);

  const reload = useCallback(() => load(pageRef.current), [load]);

  return { rows, page, setPage, totalPages, loading, error, reload };
}

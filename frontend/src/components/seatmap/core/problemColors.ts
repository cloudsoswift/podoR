/** 저장을 막는 사유의 종류. */
export type ProblemKind = "unnamed" | "tooLong" | "duplicate" | "overlap" | "outside" | "sectionOverlap";

/** 사유별 색. 캔버스의 좌석·섹션 표시와 사유 패널이 같은 값을 쓴다. */
export const PROBLEM_COLORS: Record<ProblemKind, string> = {
  unnamed: "#f59e0b",
  tooLong: "#f59e0b",
  duplicate: "#a855f7",
  overlap: "#ef4444",
  outside: "#ef4444",
  sectionOverlap: "#ef4444",
};

/** 캔버스에서 채움으로 표시하는 사유(나머지는 테두리). */
export const PROBLEM_FILLED: ReadonlySet<ProblemKind> = new Set<ProblemKind>(["overlap"]);

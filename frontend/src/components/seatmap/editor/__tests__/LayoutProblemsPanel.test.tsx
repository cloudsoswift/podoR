import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LayoutProblem } from "@/components/seatmap/core/layoutValidation";
import LayoutProblemsPanel from "../LayoutProblemsPanel";

const problems: LayoutProblem[] = [
  { kind: "unnamed", sectionId: "s", message: "A구역: 이름 없는 줄 1개" },
  { kind: "overlap", sectionId: "s", message: "A구역: 겹친 좌석 2석" },
];

test("사유가 없으면 아무것도 그리지 않는다", () => {
  const { container } = render(<LayoutProblemsPanel problems={[]} />);
  expect(container).toBeEmptyDOMElement();
});

test("제목·메시지·종류별 색 점", () => {
  const { container } = render(<LayoutProblemsPanel problems={problems} />);
  expect(screen.getByText("저장 불가 2건")).toBeInTheDocument();
  expect(screen.getByText("A구역: 이름 없는 줄 1개")).toBeInTheDocument();
  const unnamed = container.querySelector<HTMLElement>('[data-kind="unnamed"]')!;
  expect(unnamed.style.borderColor).toBe("rgb(245, 158, 11)");
  expect(unnamed.style.backgroundColor).toBe("transparent");
  const overlap = container.querySelector<HTMLElement>('[data-kind="overlap"]')!;
  expect(overlap.style.backgroundColor).toBe("rgb(239, 68, 68)");
});

test("접기를 누르면 목록이 숨고 제목은 남는다", async () => {
  render(<LayoutProblemsPanel problems={problems} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "접기" }));
  expect(screen.queryByText("A구역: 이름 없는 줄 1개")).not.toBeInTheDocument();
  expect(screen.getByText("저장 불가 2건")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "펼치기" })).toBeInTheDocument();
});

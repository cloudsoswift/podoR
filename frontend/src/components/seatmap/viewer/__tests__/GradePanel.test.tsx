import { render, screen, within } from "@testing-library/react";
import GradePanel from "../GradePanel";

const grades = [
  { name: "VIP", price: 150000, color: "#e11d48" },
  { name: "R", price: 110000, color: "#7c3aed" },
  { name: "S", price: 90000, color: "#0284c7" },
];

test("등급마다 색 점·이름·가격·잔여를 보여주고, 좌석이 없는 등급은 숨긴다", () => {
  render(
    <GradePanel
      grades={grades}
      remaining={new Map([["VIP", 0], ["R", 12]])}
      total={new Map([["VIP", 4], ["R", 20]])}
    />,
  );
  const items = within(screen.getByRole("region", { name: "등급" })).getAllByRole("listitem");
  expect(items.map((li) => li.textContent)).toEqual(["VIP150,000원잔여 0", "R110,000원잔여 12"]);
  expect(items[0].querySelector("[data-grade-dot]")).toHaveStyle({ backgroundColor: "#e11d48" });
});

test("보여줄 등급이 없으면 아무것도 그리지 않는다", () => {
  const { container } = render(<GradePanel grades={grades} remaining={new Map()} total={new Map()} />);
  expect(container).toBeEmptyDOMElement();
});

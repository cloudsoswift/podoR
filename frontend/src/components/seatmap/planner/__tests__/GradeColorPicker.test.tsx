import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import GradeColorPicker from "../GradeColorPicker";

test("견본을 누르면 팔레트가 열리고, 색을 고르면 바뀌고 닫힌다", async () => {
  const user = userEvent.setup();
  const onChange = jest.fn();
  render(<GradeColorPicker value="#e11d48" onChange={onChange} label="VIP 색" />);

  expect(screen.queryByRole("button", { name: "#0284c7" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "VIP 색" }));
  expect(screen.getAllByRole("button", { name: /^#[0-9a-f]{6}$/ })).toHaveLength(10);

  await user.click(screen.getByRole("button", { name: "#0284c7" }));
  expect(onChange).toHaveBeenCalledWith("#0284c7");
  expect(screen.queryByRole("button", { name: "#0284c7" })).not.toBeInTheDocument();
});

test("사용자 지정 색 입력칸도 있다", async () => {
  const user = userEvent.setup();
  render(<GradeColorPicker value="#e11d48" onChange={jest.fn()} label="VIP 색" />);
  await user.click(screen.getByRole("button", { name: "VIP 색" }));
  expect(screen.getByLabelText("사용자 지정 색")).toHaveAttribute("type", "color");
});

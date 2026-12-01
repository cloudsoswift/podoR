import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import VenueFormModal from "../VenueFormModal";

test("저장에 성공해 닫은 뒤 다시 열면 저장·취소 버튼이 활성화돼 있다", async () => {
  const user = userEvent.setup();
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const props = { initial: null, onSubmit, onCancel: jest.fn() };
  const { rerender } = render(<VenueFormModal open {...props} />);

  await user.type(screen.getAllByRole("textbox")[0], "올림픽홀");
  await user.type(screen.getAllByRole("textbox")[1], "서울");
  await user.click(screen.getByRole("button", { name: "저장" }));
  expect(onSubmit).toHaveBeenCalledTimes(1);

  // 부모가 성공 후 모달을 닫았다가 다시 연다
  rerender(<VenueFormModal open={false} {...props} />);
  rerender(<VenueFormModal open {...props} />);

  expect(screen.getByRole("button", { name: "저장" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "취소" })).toBeEnabled();
  expect(screen.getAllByRole("textbox")[0]).toHaveValue("");
});

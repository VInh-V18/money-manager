import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CurrencyInput } from "./CurrencyInput";

function Harness({ onValue }: { onValue: (n: number) => void }) {
  const [value, setValue] = useState<number>(0);
  return (
    <CurrencyInput
      aria-label="amount"
      value={value || ""}
      onChange={(n) => {
        setValue(n);
        onValue(n);
      }}
    />
  );
}

describe("CurrencyInput", () => {
  it("gõ số hiển thị có ngăn cách hàng nghìn và trả về số", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText("amount");
    await userEvent.type(input, "1500000");
    expect(input).toHaveValue("1.500.000");
    expect(onValue).toHaveBeenLastCalledWith(1500000);
  });

  it("bỏ ký tự không phải số và giới hạn 12 chữ số", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText("amount");
    await userEvent.type(input, "12a3b4");
    expect(onValue).toHaveBeenLastCalledWith(1234);
    await userEvent.clear(input);
    await userEvent.type(input, "99999999999999999");
    expect(onValue).toHaveBeenLastCalledWith(999999999999);
  });

  it("xóa hết -> 0", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText("amount");
    await userEvent.type(input, "5");
    await userEvent.clear(input);
    expect(onValue).toHaveBeenLastCalledWith(0);
  });
});

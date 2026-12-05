/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): CurrencyInput, CurrencyInput ngoai te / so am, CurrencyInput — dan so tien.
 * Chay: cd frontend && npx vitest run src/components/common/CurrencyInput.test.tsx
 */

import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CurrencyInput } from "./CurrencyInput";

function Harness({ onValue, decimals = 0, allowNegative = false }: { onValue: (n: number) => void; decimals?: number; allowNegative?: boolean }) {
  const [value, setValue] = useState<number>(0);
  return (
    <CurrencyInput
      aria-label="amount"
      decimals={decimals}
      allowNegative={allowNegative}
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

describe("CurrencyInput ngoại tệ / số âm", () => {
  it("cho phép phần thập phân bằng dấu phẩy hoặc dấu chấm vừa gõ, không nhầm dấu nhóm nghìn", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} decimals={2} />);
    const input = screen.getByLabelText("amount");
    await userEvent.type(input, "12345");
    expect(input).toHaveValue("12.345");
    expect(onValue).toHaveBeenLastCalledWith(12345);
    await userEvent.type(input, "6.75");
    expect(input).toHaveValue("123.456,75");
    expect(onValue).toHaveBeenLastCalledWith(123456.75);
    await userEvent.type(input, "9"); // toi da 2 chu so le
    expect(onValue).toHaveBeenLastCalledWith(123456.75);
  });

  it("số âm chỉ khi được bật", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} allowNegative />);
    const input = screen.getByLabelText("amount");
    await userEvent.type(input, "-25000");
    expect(input).toHaveValue("-25.000");
    expect(onValue).toHaveBeenLastCalledWith(-25000);
  });

  it("VND bỏ qua dấu trừ khi không cho số âm", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    await userEvent.type(screen.getByLabelText("amount"), "-500");
    expect(onValue).toHaveBeenLastCalledWith(500);
  });
});

describe("CurrencyInput — dán số tiền", () => {
  const paste = async (decimals: number, text: string) => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} decimals={decimals} />);
    const input = screen.getByLabelText("amount");
    await userEvent.click(input);
    await userEvent.paste(text);
    return { onValue, input };
  };

  it("hiểu cả kiểu Mỹ và kiểu Việt khi dán vào ô ngoại tệ", async () => {
    expect((await paste(2, "1,234.56")).onValue).toHaveBeenLastCalledWith(1234.56);
  });
  it("kiểu Việt 1.234,56", async () => {
    expect((await paste(2, "1.234,56")).onValue).toHaveBeenLastCalledWith(1234.56);
  });
  it("chỉ có dấu thập phân", async () => {
    expect((await paste(2, "12.5")).onValue).toHaveBeenLastCalledWith(12.5);
  });
  it("VND: dấu phẩy hay dấu chấm đều là ngăn cách hàng nghìn", async () => {
    const a = await paste(0, "1,500,000");
    expect(a.onValue).toHaveBeenLastCalledWith(1500000);
    expect(a.input).toHaveValue("1.500.000");
  });
  it("VND dán kèm ký hiệu tiền tệ", async () => {
    expect((await paste(0, "2.000.000 ₫")).onValue).toHaveBeenLastCalledWith(2000000);
  });
});

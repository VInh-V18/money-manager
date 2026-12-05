/**
 * Bo chon icon / mau trong form (vi, danh muc, muc tieu, mau chi nhanh). Moi lua chon la 1 nut bat/tat
 * (aria-pressed) co ten de trinh doc man hinh doc duoc.
 */

import { IconBubble } from "@/components/common/IconBubble";
import { cn } from "@/lib/utils";

interface PickerProps<T extends string> {
  options: readonly T[];
  value?: string | null;
  onChange: (value: T) => void;
}

/** Chon 1 icon trong bo icon (nut bat/tat co ten cho trinh doc man hinh) */
export function IconPicker<T extends string>({ options, value, onChange, color = "#6B7280" }: PickerProps<T> & { color?: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((icon) => (
        <button
          key={icon}
          type="button"
          onClick={() => onChange(icon)}
          aria-label={`Biểu tượng ${icon}`}
          aria-pressed={value === icon}
          className={cn("rounded-lg border p-2 transition", value === icon ? "border-primary bg-primary/10" : "border-border")}
        >
          <IconBubble icon={icon} color={color} size="sm" />
        </button>
      ))}
    </div>
  );
}

/** Chon 1 mau trong bang mau */
export function ColorPicker<T extends string>({ options, value, onChange }: PickerProps<T>) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((color) => (
        <button
          key={color}
          type="button"
          onClick={() => onChange(color)}
          aria-label={`Màu ${color}`}
          aria-pressed={value === color}
          className={cn("size-8 rounded-full ring-offset-2 transition", value === color && "ring-2 ring-foreground")}
          style={{ background: color }}
        />
      ))}
    </div>
  );
}

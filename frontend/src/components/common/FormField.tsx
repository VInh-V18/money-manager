/** Truong form dung chung (nhan + o nhap + goi y + loi) tu gan cac thuoc tinh ho tro trinh doc man hinh. */

import * as React from "react";
import { Label } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Props FormField gan vao o nhap de noi voi nhan / goi y / loi */
export interface FieldControlProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

interface FormFieldProps {
  label: React.ReactNode;
  /** Thong bao loi (react-hook-form: errors.name?.message) */
  error?: string;
  /** Dong goi y duoi o nhap */
  hint?: React.ReactNode;
  className?: string;
  /**
   * 1 o nhap nhan duoc id (Input, Textarea, CurrencyInput, SelectTrigger...) - FormField tu gan id/aria;
   * hoac ham nhan cac props do khi o nhap nam trong Controller.
   */
  children: React.ReactElement<Partial<FieldControlProps>> | ((control: FieldControlProps) => React.ReactNode);
}

/**
 * Nhan + o nhap + goi y + loi. Tu noi nhan voi o nhap (htmlFor/id) va loi voi aria-describedby:
 * trinh doc man hinh doc dung ten truong, bam nhan thi focus vao o nhap.
 *
 *   <FormField label="Tên" error={errors.name?.message}>
 *     <Input {...register("name")} />
 *   </FormField>
 *
 *   <FormField label="Số tiền">
 *     {(p) => <Controller control={control} name="amount" render={({ field }) => <CurrencyInput {...p} {...field} />} />}
 *   </FormField>
 */
export function FormField({ label, error, hint, className, children }: FormFieldProps) {
  // id duy nhat cho o nhap; goi y / loi co id rieng de noi bang aria-describedby
  const id = React.useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ");
  // Props gan vao o nhap: aria-invalid khi co loi, aria-describedby tro toi goi y / loi
  const control: FieldControlProps = {
    id,
    ...(error ? { "aria-invalid": true as const } : {}),
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
  };

  return (
    <div className={cn("space-y-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {typeof children === "function" ? children(control) : React.cloneElement(children, control)}
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Nhom lua chon (bang mau, bo icon...): fieldset + legend thay cho nhan khong gan duoc vao 1 o nhap */
export function FieldGroup({ label, className, children }: { label: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="mb-2 text-sm font-medium leading-none">{label}</legend>
      {children}
    </fieldset>
  );
}

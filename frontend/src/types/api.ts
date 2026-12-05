/**
 * Kieu request lay tu OpenAPI sinh tu route + zod schema cua backend (src/types/api.gen.ts,
 * tao lai bang `npm run gen:api`). Dung cho tham so cua service -> backend doi schema ma
 * frontend gui sai thi `tsc` bao loi ngay, khong doi den luc chay moi gap 400.
 */
import type { paths } from "./api.gen";

/** Phuong thuc HTTP co trong tai lieu OpenAPI */
type Method = "get" | "post" | "put" | "patch" | "delete";
/** Mo ta 1 endpoint (duong dan + phuong thuc) trong api.gen.ts */
type Operation<P extends keyof paths, M extends Method> = NonNullable<paths[P][M]>;

/** Body JSON ma endpoint chap nhan */
export type ApiBody<P extends keyof paths, M extends Method> =
  Operation<P, M> extends { requestBody?: { content: { "application/json": infer B } } } ? B : never;

/** Tham so query cua endpoint */
export type ApiQuery<P extends keyof paths, M extends Method = "get"> =
  Operation<P, M> extends { parameters: { query?: infer Q } } ? NonNullable<Q> : never;

export type { paths };

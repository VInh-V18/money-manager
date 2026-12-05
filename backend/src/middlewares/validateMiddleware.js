/**
 * Middleware factory: nhan zod schema -> validate req.body/query/params
 *
 * Cach dung:
 *   router.post("/", validate(createWalletSchema), controller.create)
 *
 * Schema duoc gan vao middleware (`.openapi`) de sinh tai lieu OpenAPI tu chinh
 * cac route that (src/docs/openapiGenerator.js) -> tai lieu khong lech voi code.
 */
export const validate = (schema, source = "body") => {
  const middleware = (req, res, next) => {
    // Kiem tra du lieu theo schema zod (khong nem loi, tra ket qua)
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      // Sai -> 400 kem danh sach loi tung truong de frontend hien canh o nhap
      return res.status(400).json({
        success: false,
        message: "Dữ liệu không hợp lệ",
        errors: result.error.issues.map((e) => ({
          field: e.path.join("."),
          message: e.message,
        })),
      });
    }
    // Express 5 exposes req.query as a getter-only property, so direct assignment
    // throws. Define an own property to keep parsed/default/coerced query values.
    if (source === "query") {
      Object.defineProperty(req, "query", {
        value: result.data,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    } else {
      // ghi de bang ban da parse (co default value, da ep kieu)
      req[source] = result.data;
    }
    next();
  };
  middleware.openapi = { schema, source };
  return middleware;
};

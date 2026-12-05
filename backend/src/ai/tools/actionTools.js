/**
 * Tool GHI DU LIEU - chi tao DE XUAT (AiPendingAction, status=pending).
 * Server chi thuc thi khi nguoi dung bam "Xac nhan" (xem ai/actions.js).
 * Nho vay, ke ca khi model bi prompt-injection qua mo ta giao dich,
 * khong co dong tien nao bi di chuyen ma nguoi dung khong thay.
 */
import { z } from "zod";
import { Wallet, Category, FinancialGoal, Debt, AiPendingAction } from "../../models/index.js";
import { money } from "../../validations/common.js";
import { dateArg, idArg, todayStr } from "./helpers.js";

export const ACTION_TTL_MS = 30 * 60 * 1000;

/** Loi do tham so AI truyen vao khong hop le: tra lai cho AI tu sua (khong phai loi he thong) */
class ToolInputError extends Error {}
const fail = (msg) => {
  throw new ToolInputError(msg);
};

/** Dinh dang so tien cho the xac nhan ("1.250.000 d", "12,5 USD") */
const fmt = (v, currency = "VND") =>
  `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(v))} ${currency === "VND" ? "đ" : currency}`;

/** Vi phai cua nguoi dung va dang hoat dong; sai thi bao AI chon lai id vi trong danh sach */
const ownWallet = async (userId, id, label = "Ví") => {
  const w = await Wallet.findOne({ where: { id, userId } });
  if (!w) fail(`${label} #${id} không tồn tại hoặc không thuộc người dùng. Hãy dùng id ví trong danh sách.`);
  if (!w.isActive) fail(`${label} "${w.name}" đã ngừng hoạt động.`);
  return w;
};

/** Luu de xuat cho nguoi dung xac nhan (het han sau ACTION_TTL_MS); AI khong tu ghi du lieu */
const savePending = async ({ userId, sessionId }, kind, payload, preview) => {
  const action = await AiPendingAction.create({
    userId,
    sessionId,
    kind,
    payload,
    preview,
    expiresAt: new Date(Date.now() + ACTION_TTL_MS),
  });
  return {
    __action: action,
    result: {
      status: "awaiting_user_confirmation",
      actionId: action.id,
      summary: preview.title,
      instruction:
        "Đã tạo thẻ xác nhận trong giao diện. CHƯA có thay đổi nào. Hãy tóm tắt ngắn và nhắc người dùng bấm Xác nhận hoặc Hủy; không nói là đã thực hiện xong.",
    },
  };
};

const proposeTransaction = {
  name: "propose_transaction",
  label: "Soạn giao dịch",
  kind: "write",
  description:
    "Đề xuất tạo 1 giao dịch thu/chi. KHÔNG ghi ngay: người dùng phải bấm Xác nhận. Dùng khi người dùng kể một khoản đã chi/thu (vd 'ăn trưa 45k', 'nhận lương 15tr'). Chọn walletId/categoryId từ danh sách trong ngữ cảnh; nếu không rõ ví thì dùng ví tiền mặt/ví đầu tiên và nói rõ.",
  parameters: {
    type: "object",
    properties: {
      type: { type: "string", enum: ["income", "expense"] },
      amount: { type: "number", description: "Số tiền theo đơn vị tiền của ví (VND: 45k = 45000, 1tr2 = 1200000)" },
      walletId: { type: "integer" },
      categoryId: { type: "integer", description: "Danh mục cùng loại thu/chi, có thể bỏ trống" },
      description: { type: "string", description: "Mô tả ngắn, tối đa 120 ký tự" },
      transactionDate: { type: "string", description: "YYYY-MM-DD, mặc định hôm nay" },
      note: { type: "string" },
    },
    required: ["type", "amount", "walletId"],
  },
  schema: z.object({
    type: z.enum(["income", "expense"]),
    amount: money(),
    walletId: idArg,
    categoryId: idArg.optional().nullable(),
    description: z.string().trim().max(255).optional().nullable(),
    transactionDate: dateArg.optional(),
    note: z.string().trim().max(1000).optional().nullable(),
  }),
  handler: (ctx, a) => proposeTransactionDraft(ctx, a),
};

/**
 * Tao de xuat giao dich (cho nguoi dung xac nhan). Dung chung cho AI agent, nhap bang
 * giong noi va doc anh hoa don. extra: receiptUrl (anh da luu), source (nguon tao).
 */
export const proposeTransactionDraft = async (ctx, a, { receiptUrl = null, source = "ai_agent", warnings: extraWarnings = [] } = {}) => {
  const wallet = await ownWallet(ctx.userId, a.walletId);
  let category = null;
  if (a.categoryId) {
    category = await Category.findOne({ where: { id: a.categoryId, userId: ctx.userId } });
    if (!category) fail(`Danh mục #${a.categoryId} không tồn tại.`);
    if (category.type !== a.type) fail(`Danh mục "${category.name}" là loại ${category.type}, không khớp ${a.type}.`);
  }
  const date = a.transactionDate || todayStr();
  if (date > todayStr()) fail("Ngày giao dịch không được ở tương lai.");

  const warnings = [...extraWarnings];
  if (a.type === "expense" && Number(wallet.balance) < a.amount) {
    warnings.push(`Ví "${wallet.name}" chỉ còn ${fmt(wallet.balance, wallet.currency)} — không đủ để chi.`);
  }
  const payload = {
    type: a.type,
    amount: a.amount,
    walletId: wallet.id,
    categoryId: category?.id ?? null,
    description: a.description || null,
    note: a.note || null,
    transactionDate: date,
    receiptUrl,
    source,
  };
  return savePending(ctx, "create_transaction", payload, {
    title: `${a.type === "income" ? "Ghi khoản thu" : "Ghi khoản chi"} ${fmt(a.amount, wallet.currency)}`,
    fields: [
      { label: "Loại", value: a.type === "income" ? "Thu nhập" : "Chi tiêu" },
      { label: "Số tiền", value: fmt(a.amount, wallet.currency) },
      { label: "Ví", value: wallet.name },
      { label: "Danh mục", value: category?.name || "Chưa phân loại" },
      { label: "Ngày", value: date },
      ...(a.description ? [{ label: "Mô tả", value: a.description }] : []),
      ...(receiptUrl ? [{ label: "Ảnh hóa đơn", value: "Đã đính kèm" }] : []),
    ],
    warnings,
  });
};

const proposeTransfer = {
  name: "propose_transfer",
  label: "Soạn lệnh chuyển ví",
  kind: "write",
  description: "Đề xuất chuyển tiền giữa 2 ví của người dùng (người dùng phải bấm Xác nhận).",
  parameters: {
    type: "object",
    properties: {
      fromWalletId: { type: "integer" },
      toWalletId: { type: "integer" },
      amount: { type: "number" },
      fee: { type: "number", description: "Phí chuyển, mặc định 0" },
      note: { type: "string" },
    },
    required: ["fromWalletId", "toWalletId", "amount"],
  },
  schema: z.object({
    fromWalletId: idArg,
    toWalletId: idArg,
    amount: money(),
    fee: z.coerce.number().min(0).default(0),
    note: z.string().trim().max(500).optional().nullable(),
  }),
  handler: async (ctx, a) => {
    if (a.fromWalletId === a.toWalletId) fail("Ví nguồn và ví đích phải khác nhau.");
    const [from, to] = await Promise.all([
      ownWallet(ctx.userId, a.fromWalletId, "Ví nguồn"),
      ownWallet(ctx.userId, a.toWalletId, "Ví đích"),
    ]);
    if ((from.currency || "VND") !== (to.currency || "VND")) fail("Hai ví khác loại tiền, chưa hỗ trợ quy đổi.");
    const warnings = [];
    if (Number(from.balance) < a.amount + a.fee) warnings.push(`Ví "${from.name}" không đủ số dư.`);
    return savePending(
      ctx,
      "transfer",
      { fromWalletId: from.id, toWalletId: to.id, amount: a.amount, fee: a.fee, note: a.note || null, transferDate: todayStr() },
      {
        title: `Chuyển ${fmt(a.amount, from.currency)}: ${from.name} → ${to.name}`,
        fields: [
          { label: "Từ ví", value: `${from.name} (${fmt(from.balance, from.currency)})` },
          { label: "Đến ví", value: to.name },
          { label: "Số tiền", value: fmt(a.amount, from.currency) },
          ...(a.fee ? [{ label: "Phí", value: fmt(a.fee, from.currency) }] : []),
        ],
        warnings,
      }
    );
  },
};

const proposeGoalContribution = {
  name: "propose_goal_contribution",
  label: "Soạn khoản nạp mục tiêu",
  kind: "write",
  description: "Đề xuất ghi nhận số tiền tiết kiệm thêm vào một mục tiêu (người dùng phải bấm Xác nhận).",
  parameters: {
    type: "object",
    properties: { goalId: { type: "integer" }, amount: { type: "number" } },
    required: ["goalId", "amount"],
  },
  schema: z.object({ goalId: idArg, amount: money() }),
  handler: async (ctx, a) => {
    const g = await FinancialGoal.findOne({ where: { id: a.goalId, userId: ctx.userId } });
    if (!g) fail(`Mục tiêu #${a.goalId} không tồn tại.`);
    if (!["active", "overdue"].includes(g.status)) fail(`Mục tiêu "${g.name}" không còn nhận tiền (${g.status}).`);
    const after = Number(g.currentAmount) + a.amount;
    return savePending(ctx, "goal_contribution", { goalId: g.id, amount: a.amount }, {
      title: `Nạp ${fmt(a.amount)} vào mục tiêu "${g.name}"`,
      fields: [
        { label: "Mục tiêu", value: g.name },
        { label: "Số tiền", value: fmt(a.amount) },
        { label: "Sau khi nạp", value: `${fmt(after)} / ${fmt(g.targetAmount)}` },
      ],
      warnings: [],
    });
  },
};

const proposeDebtPayment = {
  name: "propose_debt_payment",
  label: "Soạn khoản trả nợ",
  kind: "write",
  description:
    "Đề xuất ghi nhận thanh toán một khoản nợ (mình trả người khác, hoặc người khác trả mình). Nếu có walletId sẽ tạo giao dịch trừ/cộng ví tương ứng. Người dùng phải bấm Xác nhận.",
  parameters: {
    type: "object",
    properties: {
      debtId: { type: "integer" },
      amount: { type: "number" },
      walletId: { type: "integer", description: "Ví dùng để trả/nhận, có thể bỏ trống" },
    },
    required: ["debtId", "amount"],
  },
  schema: z.object({ debtId: idArg, amount: money(), walletId: idArg.optional().nullable() }),
  handler: async (ctx, a) => {
    const d = await Debt.findOne({ where: { id: a.debtId, userId: ctx.userId } });
    if (!d) fail(`Khoản nợ #${a.debtId} không tồn tại.`);
    if (d.status === "paid") fail("Khoản nợ đã trả hết.");
    const remaining = Number(d.amount) - Number(d.paidAmount);
    if (a.amount > remaining) fail(`Số tiền vượt số nợ còn lại (${remaining}).`);
    const wallet = a.walletId ? await ownWallet(ctx.userId, a.walletId) : null;
    return savePending(
      ctx,
      "debt_payment",
      { debtId: d.id, amount: a.amount, walletId: wallet?.id ?? null, payDate: todayStr() },
      {
        title: d.type === "owed_by_me" ? `Trả nợ ${d.personName} ${fmt(a.amount)}` : `${d.personName} trả nợ ${fmt(a.amount)}`,
        fields: [
          { label: "Người", value: d.personName },
          { label: "Số tiền", value: fmt(a.amount) },
          { label: "Còn lại sau đó", value: fmt(remaining - a.amount) },
          { label: "Ví", value: wallet ? wallet.name : "Không ghi vào ví" },
        ],
        warnings: [],
      }
    );
  },
};

const FREQUENCY_LABEL = { weekly: "hàng tuần", monthly: "hàng tháng", yearly: "hàng năm", custom: "theo chu kỳ riêng", daily: "hàng ngày" };

const proposeFixedExpense = {
  name: "propose_fixed_expense",
  label: "Soạn khoản chi cố định",
  kind: "write",
  description:
    "Đề xuất tạo 1 khoản chi cố định (hóa đơn định kỳ: tiền nhà, điện, Netflix...). KHÔNG tạo ngay: người dùng phải bấm Xác nhận. Thường dùng sau find_recurring_payments. Mặc định KHÔNG tự động trừ tiền, chỉ nhắc trước hạn.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string" },
      amount: { type: "number", description: "Số tiền mỗi kỳ theo tiền của ví" },
      walletId: { type: "integer" },
      categoryId: { type: "integer", description: "Danh mục chi, có thể bỏ trống" },
      frequency: { type: "string", enum: ["weekly", "monthly", "yearly", "custom"] },
      customIntervalDays: { type: "integer", description: "Bắt buộc nếu frequency=custom" },
      startDate: { type: "string", description: "YYYY-MM-DD: kỳ đầu tiên (thường là lần kế tiếp dự kiến)" },
      autoDeduct: { type: "boolean", description: "Tự trừ tiền khi đến hạn (mặc định false)" },
    },
    required: ["name", "amount", "walletId", "frequency", "startDate"],
  },
  schema: z
    .object({
      name: z.string().trim().min(1).max(150),
      amount: money(),
      walletId: idArg,
      categoryId: idArg.optional().nullable(),
      frequency: z.enum(["weekly", "monthly", "yearly", "custom"]),
      customIntervalDays: z.coerce.number().int().min(2).max(366).optional().nullable(),
      startDate: dateArg,
      autoDeduct: z.boolean().default(false),
    })
    .refine((a) => a.frequency !== "custom" || a.customIntervalDays, {
      message: "customIntervalDays bắt buộc khi frequency=custom",
      path: ["customIntervalDays"],
    }),
  handler: async (ctx, a) => {
    const wallet = await ownWallet(ctx.userId, a.walletId);
    let category = null;
    if (a.categoryId) {
      category = await Category.findOne({ where: { id: a.categoryId, userId: ctx.userId, type: "expense" } });
      if (!category) fail(`Danh mục chi #${a.categoryId} không tồn tại.`);
    }
    const payload = {
      name: a.name,
      amount: a.amount,
      walletId: wallet.id,
      categoryId: category?.id ?? null,
      frequency: a.frequency,
      customIntervalDays: a.frequency === "custom" ? a.customIntervalDays : null,
      startDate: a.startDate,
      autoDeduct: a.autoDeduct,
    };
    return savePending(ctx, "create_fixed_expense", payload, {
      title: `Tạo khoản chi cố định "${a.name}" ${fmt(a.amount, wallet.currency)} ${FREQUENCY_LABEL[a.frequency]}`,
      fields: [
        { label: "Số tiền mỗi kỳ", value: fmt(a.amount, wallet.currency) },
        { label: "Chu kỳ", value: a.frequency === "custom" ? `${a.customIntervalDays} ngày/lần` : FREQUENCY_LABEL[a.frequency] },
        { label: "Kỳ đầu tiên", value: a.startDate },
        { label: "Ví", value: wallet.name },
        { label: "Danh mục", value: category?.name || "Chưa phân loại" },
        { label: "Tự động trừ tiền", value: a.autoDeduct ? "Có" : "Không (chỉ nhắc)" },
      ],
      warnings: [],
    });
  },
};

export const actionTools = [proposeTransaction, proposeTransfer, proposeGoalContribution, proposeDebtPayment, proposeFixedExpense];
export { ToolInputError };

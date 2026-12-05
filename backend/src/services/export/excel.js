/** Xuat Excel: sheet giao dich + sheet tong hop theo khoang ngay */
import ExcelJS from "exceljs";
import { Op } from "sequelize";
import { Category, Transaction, Wallet } from "../../models/index.js";
import { getReportByRange } from "../reportService.js";

/**
 * Xuat Excel: 1 sheet danh sach giao dich + 1 sheet tong hop
 */
export const exportTransactionsToExcel = async (userId, fromDate, toDate) => {
  const txs = await Transaction.findAll({
    where: {
      userId,
      transactionDate: { [Op.between]: [fromDate, toDate] },
    },
    include: [
      { model: Wallet, attributes: ["id", "name", "currency"] },
      { model: Category, attributes: ["id", "name", "type"] },
    ],
    order: [["transactionDate", "DESC"]],
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = "Money Manager";
  wb.created = new Date();

  // ===== Sheet 1: Danh sach =====
  const ws = wb.addWorksheet("Giao dịch");
  ws.columns = [
    { header: "Ngày", key: "date", width: 12 },
    { header: "Loại", key: "type", width: 10 },
    { header: "Mô tả", key: "desc", width: 40 },
    { header: "Danh mục", key: "category", width: 20 },
    { header: "Ví", key: "wallet", width: 20 },
    { header: "Số tiền", key: "amount", width: 18 },
    { header: "Tiền tệ", key: "currency", width: 8 },
    { header: "Quy đổi", key: "baseAmount", width: 18 },
    { header: "Ghi chú", key: "note", width: 30 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF3B82F6" },
  };
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };

  txs.forEach((tx) => {
    ws.addRow({
      date: tx.transactionDate,
      type: tx.type === "income" ? "Thu" : "Chi",
      desc: tx.description || "",
      category: tx.Category?.name || "",
      wallet: tx.Wallet?.name || "",
      amount: Number(tx.amount),
      currency: tx.Wallet?.currency || "VND",
      baseAmount: tx.baseAmount === null ? null : Number(tx.baseAmount),
      note: tx.note || "",
    });
  });

  ws.getColumn("amount").numFmt = "#,##0.##";
  ws.getColumn("baseAmount").numFmt = "#,##0.##";

  // ===== Sheet 2: Tong hop =====
  const sumSheet = wb.addWorksheet("Tổng hợp");
  const report = await getReportByRange(userId, fromDate, toDate);
  sumSheet.columns = [
    { header: "Chỉ tiêu", key: "k", width: 30 },
    { header: "Giá trị", key: "v", width: 25 },
  ];
  sumSheet.getRow(1).font = { bold: true };
  sumSheet.addRows([
    { k: "Khoảng thời gian", v: `${fromDate} - ${toDate}` },
    { k: "Tổng thu", v: report.summary.income },
    { k: "Tổng chi", v: report.summary.expense },
    { k: "Còn lại", v: report.summary.net },
    { k: "Tỉ lệ tiết kiệm (%)", v: report.summary.savingRate },
    { k: "Số GD thu", v: report.summary.incomeCount },
    { k: "Số GD chi", v: report.summary.expenseCount },
  ]);

  return wb.xlsx.writeBuffer();
};

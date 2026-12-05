/** Bao cao PDF theo khoang ngay */
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { getReportByRange } from "../reportService.js";

/** So -> "1.250.000 d" (lam tron, dinh dang Viet Nam) */
const formatVND = (n) =>
  new Intl.NumberFormat("vi-VN").format(Math.round(Number(n) || 0)) + " đ";

// Helvetica chuan cua PDF khong co glyph tieng Viet (ra chu loi "B?O C?O").
// Nhung font DejaVu (giay phep tu do, xem assets/fonts/LICENSE-DejaVu.txt).
const FONT_DIR = fileURLToPath(new URL("../../assets/fonts/", import.meta.url));
const PDF_FONT = path.join(FONT_DIR, "DejaVuSans.ttf");
const PDF_FONT_BOLD = path.join(FONT_DIR, "DejaVuSans-Bold.ttf");

/**
 * Xuat PDF bao cao tom tat
 */
export const exportReportToPDF = async (userId, fromDate, toDate) => {
  const report = await getReportByRange(userId, fromDate, toDate);
  const doc = new PDFDocument({ margin: 50, size: "A4", info: { Title: "Báo cáo tài chính" } });
  doc.registerFont("Regular", PDF_FONT);
  doc.registerFont("Bold", PDF_FONT_BOLD);
  doc.font("Regular");

  // gom buffer cua stream
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  // ===== Header =====
  doc.fontSize(20).text("BÁO CÁO TÀI CHÍNH", { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(11).fillColor("#666").text(`Từ ${fromDate} đến ${toDate}`, { align: "center" });
  doc.moveDown(2);

  // ===== Tong quat =====
  doc.fillColor("black").fontSize(14).text("Tổng quát", { underline: true });
  doc.moveDown(0.5);
  doc.fontSize(11);
  const lines = [
    ["Tổng thu", formatVND(report.summary.income)],
    ["Tổng chi", formatVND(report.summary.expense)],
    ["Còn lại", formatVND(report.summary.net)],
    ["Tỉ lệ tiết kiệm", `${report.summary.savingRate}%`],
    ["Số giao dịch thu", String(report.summary.incomeCount)],
    ["Số giao dịch chi", String(report.summary.expenseCount)],
  ];
  lines.forEach(([k, v]) => {
    doc.text(`${k}: `, { continued: true }).font("Bold").text(v).font("Regular");
  });

  doc.moveDown(1.5);

  // ===== Theo danh muc =====
  doc.fontSize(14).text("Chi tiết theo danh mục", { underline: true });
  doc.moveDown(0.5);
  doc.fontSize(11);
  const expenseCats = report.byCategory.filter((c) => c.type === "expense");
  if (expenseCats.length === 0) {
    doc.fillColor("#999").text("(Không có dữ liệu)").fillColor("black");
  } else {
    expenseCats.forEach((c) => {
      const name = c.category?.name || "(không)";
      doc.text(`- ${name}: `, { continued: true })
        .font("Bold")
        .text(formatVND(c.total), { continued: true })
        .font("Regular")
        .text(` (${c.count} GD)`);
    });
  }

  doc.moveDown(1.5);

  // ===== Top giao dich lon =====
  doc.fontSize(14).text("Top 5 khoản chi lớn nhất", { underline: true });
  doc.moveDown(0.5);
  doc.fontSize(11);
  if (report.topTransactions.length === 0) {
    doc.fillColor("#999").text("(Không có dữ liệu)").fillColor("black");
  } else {
    report.topTransactions.forEach((t, i) => {
      doc.text(`${i + 1}. ${t.description || "(không mô tả)"}: `, { continued: true })
        .font("Bold")
        .text(formatVND(t.amount), { continued: true })
        .font("Regular")
        .text(` - ${t.transactionDate}`);
    });
  }

  doc.moveDown(2);
  doc.fontSize(9).fillColor("#999")
    .text(`Tạo bởi Money Manager | ${new Date().toLocaleString("vi-VN")}`, { align: "center" });

  doc.end();
  return done;
};

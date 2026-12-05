#!/usr/bin/env bash
# Kiem tra DB sau khoi phuc co dung la du lieu Money Manager day du:
#  - cac bang chinh ton tai, migration moi nhat da ghi trong SequelizeMeta
#  - so du moi vi khop dong cuoi trong lich su so du (khong mat giao dich)
# In thong ke; thoat ma 1 neu co bat thuong.
set -euo pipefail
: "${RESTORE_DB_HOST:?}" "${RESTORE_DB_USER:?}" "${RESTORE_DB_NAME:?}"
MYSQL_BIN="$(command -v mysql || command -v mariadb)"
export MYSQL_PWD="${RESTORE_DB_PASSWORD:-}"
Q() { "$MYSQL_BIN" --host="$RESTORE_DB_HOST" --port="${RESTORE_DB_PORT:-3306}" --user="$RESTORE_DB_USER" -N -B "$RESTORE_DB_NAME" -e "$1"; }

fail=0
# Cac bang chinh phai ton tai
for table in users wallets transactions categories SequelizeMeta wallet_balance_histories; do
  if ! Q "SELECT 1 FROM \`$table\` LIMIT 1" >/dev/null 2>&1; then echo "✗ Thiếu bảng $table"; fail=1; fi
done
# Migration moi nhat trong code; ban sao luu cu hon chi canh bao (server tu chay migration khi khoi dong)
LATEST_EXPECTED="$(ls -1 "$(dirname "$0")/../backend/src/migrations" | sort | tail -n 1)"
if ! Q "SELECT name FROM SequelizeMeta" | grep -qx "$LATEST_EXPECTED"; then
  echo "⚠ Bản sao lưu chưa có migration $LATEST_EXPECTED (bản cũ hơn code hiện tại — server sẽ tự chạy khi khởi động)"
fi
echo "Thống kê: $(Q "SELECT CONCAT((SELECT COUNT(*) FROM users),' user, ',(SELECT COUNT(*) FROM wallets),' ví, ',(SELECT COUNT(*) FROM transactions),' giao dịch')")"
# so du hien tai cua vi phai bang balanceAfter cua ban ghi lich su moi nhat (neu co)
MISMATCH="$(Q "SELECT COUNT(*) FROM wallets w JOIN (SELECT h.walletId, h.afterBalance FROM wallet_balance_histories h JOIN (SELECT walletId, MAX(id) mid FROM wallet_balance_histories GROUP BY walletId) last ON last.mid = h.id) lh ON lh.walletId = w.id WHERE ROUND(lh.afterBalance,2) <> ROUND(w.balance,2)")"
if [[ "$MISMATCH" != "0" ]]; then echo "✗ $MISMATCH ví có số dư lệch lịch sử"; fail=1; else echo "✓ Số dư ví khớp lịch sử"; fi
exit $fail

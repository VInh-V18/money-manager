#!/usr/bin/env bash
# Khoi phuc ban sao luu vao 1 DB MySQL.
#   scripts/db-restore.sh latest            # ban moi nhat tren S3/R2 (hoac BACKUP_DIR)
#   scripts/db-restore.sh <ten-file|duong-dan>
# Bien moi truong dich: RESTORE_DB_HOST RESTORE_DB_PORT RESTORE_DB_USER RESTORE_DB_PASSWORD RESTORE_DB_NAME
# An toan: tu choi ghi de DB co ten khong chua restore|test|staging|drill tru khi RESTORE_ALLOW_ANY_DB=yes.
set -euo pipefail

SOURCE="${1:-latest}"
: "${RESTORE_DB_HOST:?Thiếu RESTORE_DB_HOST}" "${RESTORE_DB_USER:?Thiếu RESTORE_DB_USER}" "${RESTORE_DB_NAME:?Thiếu RESTORE_DB_NAME}"
RESTORE_DB_PORT="${RESTORE_DB_PORT:-3306}"
if [[ ! "$RESTORE_DB_NAME" =~ (restore|test|staging|drill) && "${RESTORE_ALLOW_ANY_DB:-}" != "yes" ]]; then
  echo "✗ Không khôi phục đè lên '$RESTORE_DB_NAME' (đặt RESTORE_ALLOW_ANY_DB=yes nếu thật sự muốn)" >&2
  exit 1
fi
PREFIX="${BACKUP_S3_PREFIX:-money-manager}"
PREFIX="${PREFIX%/}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
S3_ARGS=()
[[ -n "${BACKUP_S3_ENDPOINT:-}" ]] && S3_ARGS=(--endpoint-url "$BACKUP_S3_ENDPOINT")

# Lay file: tu S3 / R2 (ban moi nhat hoac theo ten), hoac tu may (BACKUP_DIR / duong dan)
if [[ -n "${BACKUP_S3_BUCKET:-}" && ! -f "$SOURCE" ]]; then
  if [[ "$SOURCE" == "latest" ]]; then
    SOURCE="$(aws "${S3_ARGS[@]}" s3 ls "s3://$BACKUP_S3_BUCKET/$PREFIX/" | awk '{print $4}' | grep -E '\.sql\.gz(\.enc)?$' | sort | tail -n 1)"
    [[ -z "$SOURCE" ]] && { echo "✗ Không có bản sao lưu nào" >&2; exit 1; }
  fi
  NAME="$(basename "$SOURCE")"
  aws "${S3_ARGS[@]}" s3 cp --only-show-errors "s3://$BACKUP_S3_BUCKET/$PREFIX/$NAME" "$WORK/$NAME"
  aws "${S3_ARGS[@]}" s3 cp --only-show-errors "s3://$BACKUP_S3_BUCKET/$PREFIX/$NAME.sha256" "$WORK/$NAME.sha256" || true
else
  if [[ "$SOURCE" == "latest" ]]; then
    DIR="${BACKUP_DIR:-./backups}"
    SOURCE="$DIR/$(ls -1 "$DIR" | grep -E '\.sql\.gz(\.enc)?$' | sort | tail -n 1)"
  fi
  NAME="$(basename "$SOURCE")"
  cp "$SOURCE" "$WORK/$NAME"
  [[ -f "$SOURCE.sha256" ]] && cp "$SOURCE.sha256" "$WORK/$NAME.sha256"
fi
FILE="$WORK/$NAME"
echo "→ Khôi phục $NAME vào $RESTORE_DB_NAME@$RESTORE_DB_HOST"

# Kiem tra checksum (neu co) truoc khi giai ma / khoi phuc
if [[ -f "$FILE.sha256" ]]; then
  [[ "$(sha256sum "$FILE" | awk '{print $1}')" == "$(cat "$FILE.sha256")" ]] || { echo "✗ Sai checksum — file hỏng" >&2; exit 1; }
  echo "✓ Checksum khớp"
fi
if [[ "$NAME" == *.enc ]]; then
  : "${BACKUP_ENCRYPTION_KEY:?File đã mã hoá: cần BACKUP_ENCRYPTION_KEY}"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_ENCRYPTION_KEY -in "$FILE" -out "${FILE%.enc}"
  FILE="${FILE%.enc}"
fi

# Xoa va tao lai DB dich roi nap file SQL
MYSQL_BIN="$(command -v mysql || command -v mariadb)"
SSL_ARGS=()
if [[ "${RESTORE_DB_SSL:-false}" == "true" ]]; then
  if "$MYSQL_BIN" --help 2>/dev/null | grep -q -- "--ssl-mode"; then SSL_ARGS=(--ssl-mode=REQUIRED); else SSL_ARGS=(--ssl); fi
fi
# Mat khau qua bien moi truong (khong lo tren dong lenh)
export MYSQL_PWD="${RESTORE_DB_PASSWORD:-}"
CONN=(--host="$RESTORE_DB_HOST" --port="$RESTORE_DB_PORT" --user="$RESTORE_DB_USER" "${SSL_ARGS[@]}")
"$MYSQL_BIN" "${CONN[@]}" -e "DROP DATABASE IF EXISTS \`$RESTORE_DB_NAME\`; CREATE DATABASE \`$RESTORE_DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
gzip -dc "$FILE" | "$MYSQL_BIN" "${CONN[@]}" --default-character-set=utf8mb4 "$RESTORE_DB_NAME"
echo "✓ Đã khôi phục $NAME"

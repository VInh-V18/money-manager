#!/usr/bin/env bash
# Sao luu MySQL -> file .sql.gz (ma hoa AES-256 neu co BACKUP_ENCRYPTION_KEY)
# -> S3/R2 (neu co BACKUP_S3_BUCKET) hoac thu muc BACKUP_DIR, giu BACKUP_RETENTION ban moi nhat.
#
# Bien moi truong:
#   DB_HOST DB_PORT DB_USER DB_PASSWORD DB_NAME   (bat buoc tru DB_PORT=3306)
#   DB_SSL=true                                    (Aiven: bat buoc SSL)
#   BACKUP_ENCRYPTION_KEY                          (khuyen nghi; giu o noi khac voi bucket!)
#   BACKUP_S3_BUCKET BACKUP_S3_PREFIX BACKUP_S3_ENDPOINT (R2: https://<account>.r2.cloudflarestorage.com)
#   AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION (R2: auto)
#   BACKUP_DIR=./backups  BACKUP_RETENTION=14
set -euo pipefail

: "${DB_HOST:?Thiếu DB_HOST}" "${DB_USER:?Thiếu DB_USER}" "${DB_NAME:?Thiếu DB_NAME}"
DB_PORT="${DB_PORT:-3306}"
RETENTION="${BACKUP_RETENTION:-14}"
PREFIX="${BACKUP_S3_PREFIX:-money-manager}"
PREFIX="${PREFIX%/}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
# Thu muc tam, tu xoa khi script ket thuc (ke ca khi loi)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# mysqldump (MySQL) hoac mariadb-dump (MariaDB); ban moi dung --ssl-mode, ban cu dung --ssl
DUMP_BIN="$(command -v mysqldump || command -v mariadb-dump)"
SSL_ARGS=()
if [[ "${DB_SSL:-false}" == "true" ]]; then
  if "$DUMP_BIN" --help 2>/dev/null | grep -q -- "--ssl-mode"; then SSL_ARGS=(--ssl-mode=REQUIRED); else SSL_ARGS=(--ssl); fi
fi
EXTRA_ARGS=()
# MySQL co GTID (Aiven): khong ghi SET @@GLOBAL.GTID_PURGED -> khoi phuc sang may khac khong loi
if "$DUMP_BIN" --help 2>/dev/null | grep -q -- "--set-gtid-purged"; then EXTRA_ARGS+=(--set-gtid-purged=OFF); fi
if "$DUMP_BIN" --help 2>/dev/null | grep -q -- "--column-statistics"; then EXTRA_ARGS+=(--column-statistics=0); fi

NAME="${DB_NAME}-${STAMP}.sql.gz"
echo "→ Dump ${DB_NAME}@${DB_HOST}:${DB_PORT}"
# --single-transaction: anh chup nhat quan, khong khoa bang (InnoDB); --quick: doc tung dong, it ton RAM
MYSQL_PWD="${DB_PASSWORD:-}" "$DUMP_BIN" \
  --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" "${SSL_ARGS[@]}" \
  --single-transaction --quick --routines --triggers --no-tablespaces \
  --default-character-set=utf8mb4 "${EXTRA_ARGS[@]}" \
  "$DB_NAME" | gzip -9 > "$WORK/$NAME"

# file rong / dump do = loi (mysqldump ghi dong "-- Dump completed" khi xong)
if ! gzip -dc "$WORK/$NAME" | tail -n 3 | grep -q "Dump completed"; then
  echo "✗ Dump không hoàn tất" >&2
  exit 1
fi

FILE="$WORK/$NAME"
# Ma hoa AES-256 (khoa doc tu bien moi truong, khong hien tren dong lenh / danh sach tien trinh)
if [[ -n "${BACKUP_ENCRYPTION_KEY:-}" ]]; then
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_ENCRYPTION_KEY -in "$FILE" -out "$FILE.enc"
  rm -f "$FILE"
  FILE="$FILE.enc"
  NAME="$NAME.enc"
fi
# File .sha256 de kiem tra file con nguyen ven khi khoi phuc
sha256sum "$FILE" | awk '{print $1}' > "$FILE.sha256"
SIZE="$(stat -c %s "$FILE")"
echo "✓ Đã tạo $NAME ($SIZE bytes)"

# Co bucket -> tai len S3 / R2; khong thi luu vao thu muc BACKUP_DIR
if [[ -n "${BACKUP_S3_BUCKET:-}" ]]; then
  S3_ARGS=()
  [[ -n "${BACKUP_S3_ENDPOINT:-}" ]] && S3_ARGS=(--endpoint-url "$BACKUP_S3_ENDPOINT")
  aws "${S3_ARGS[@]}" s3 cp --only-show-errors "$FILE" "s3://$BACKUP_S3_BUCKET/$PREFIX/$NAME"
  aws "${S3_ARGS[@]}" s3 cp --only-show-errors "$FILE.sha256" "s3://$BACKUP_S3_BUCKET/$PREFIX/$NAME.sha256"
  echo "✓ Đã tải lên s3://$BACKUP_S3_BUCKET/$PREFIX/$NAME"
  # giu RETENTION ban moi nhat (ten file co timestamp -> sap xep theo ten = theo thoi gian)
  mapfile -t ALL < <(aws "${S3_ARGS[@]}" s3 ls "s3://$BACKUP_S3_BUCKET/$PREFIX/" | awk '{print $4}' | grep -E "^${DB_NAME}-[0-9TZ]+\.sql\.gz(\.enc)?$" | sort)
  if (( ${#ALL[@]} > RETENTION )); then
    for old in "${ALL[@]:0:${#ALL[@]}-RETENTION}"; do
      aws "${S3_ARGS[@]}" s3 rm --only-show-errors "s3://$BACKUP_S3_BUCKET/$PREFIX/$old"
      aws "${S3_ARGS[@]}" s3 rm --only-show-errors "s3://$BACKUP_S3_BUCKET/$PREFIX/$old.sha256" || true
      echo "  - xoá bản cũ $old"
    done
  fi
else
  DEST="${BACKUP_DIR:-./backups}"
  mkdir -p "$DEST"
  cp "$FILE" "$FILE.sha256" "$DEST/"
  echo "✓ Đã lưu $DEST/$NAME"
  mapfile -t ALL < <(ls -1 "$DEST" | grep -E "^${DB_NAME}-[0-9TZ]+\.sql\.gz(\.enc)?$" | sort)
  if (( ${#ALL[@]} > RETENTION )); then
    for old in "${ALL[@]:0:${#ALL[@]}-RETENTION}"; do
      rm -f "$DEST/$old" "$DEST/$old.sha256"
      echo "  - xoá bản cũ $old"
    done
  fi
fi
# Bao ten file cho buoc sau cua GitHub Actions (job restore-drill)
echo "BACKUP_NAME=$NAME" >> "${GITHUB_OUTPUT:-/dev/null}"

#!/usr/bin/env bash
# Chay cung bo kiem tra nhu CI (tru build Android/iOS) truoc khi day code / mo PR.
#
#   scripts/check.sh            lint + typecheck + test + build cho backend va frontend
#   scripts/check.sh --fast     bo qua test can DB (chi lint, typecheck, unit test frontend)
#   scripts/check.sh --e2e      them Playwright E2E (can DB + Chrome, xem frontend/playwright.config.ts)
#   scripts/check.sh --upgrade  them kiem tra nang cap DB: ban origin/main (production) -> ban hien tai
#
# Test backend can MySQL/MariaDB that + (tuy chon) Redis:
#   DB_USER=... DB_PASSWORD=... [DB_HOST/DB_PORT/DB_NAME] [REDIS_TEST_URL=redis://127.0.0.1:6379/15] scripts/check.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FAST=false
E2E=false
UPGRADE=false
for arg in "$@"; do
  case "$arg" in
    --fast) FAST=true ;;
    --e2e) E2E=true ;;
    --upgrade) UPGRADE=true ;;
    *) echo "Tham số không hợp lệ: $arg" >&2; exit 2 ;;
  esac
done

# In tieu de tung buoc (mau xanh)
step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

cd "$ROOT/backend"
step "backend: lint"; npm run --silent lint
step "backend: cú pháp"; npm run --silent check >/dev/null
step "backend: typecheck"; npm run --silent typecheck
step "backend: OpenAPI khớp route"; npm run --silent openapi:check
if [ "$FAST" = false ]; then
  step "backend: unit + integration test"; npm test --silent
fi

cd "$ROOT/frontend"
step "frontend: lint"; npm run --silent lint
step "frontend: kiểu API khớp docs/openapi.json"
npm run --silent gen:api >/dev/null
git diff --exit-code -- src/types/api.gen.ts || {
  echo "src/types/api.gen.ts đã cũ: commit bản vừa sinh lại" >&2
  exit 1
}
step "frontend: unit test"; npm test --silent
step "frontend: build (tsc + vite)"; npm run --silent build >/dev/null
if [ "$E2E" = true ]; then
  step "frontend: E2E (Playwright)"; npx playwright test
fi

# Lay ban origin/main vao worktree tam, cai thu vien, chay upgrade-check (ban cu tao du lieu -> ban moi nang cap DB)
if [ "$UPGRADE" = true ]; then
  step "nâng cấp DB: origin/main -> bản hiện tại"
  OLD_TREE="$(mktemp -d)/production"
  git -C "$ROOT" fetch -q origin main
  git -C "$ROOT" worktree add -q --detach "$OLD_TREE" origin/main
  trap 'git -C "$ROOT" worktree remove --force "$OLD_TREE" >/dev/null 2>&1' EXIT
  (cd "$OLD_TREE/backend" && { npm ci --omit=dev --no-audit --no-fund --silent || npm install --omit=dev --no-audit --no-fund --silent; })
  (cd "$ROOT/backend" && node scripts/upgrade-check.mjs --old "$OLD_TREE/backend" --new .)
fi

printf '\n\033[1;32m✓ Tất cả kiểm tra đều qua\033[0m\n'

#!/usr/bin/env bash
# Run ON the VPS as root from /www/wwwroot/1clkaccess.store/panel
# Usage: bash scripts/server-update-extension.sh
set -euo pipefail

ROOT="/www/wwwroot/1clkaccess.store/panel"
cd "$ROOT"

git config --global --add safe.directory "$ROOT" 2>/dev/null || true
git fetch origin main
git reset --hard origin/main
echo "HEAD=$(git log -1 --oneline)"

# Save-in-browser column (idempotent) — load DB creds only, not NODE_ENV
# (NODE_ENV=production makes npm ci skip typescript → tsc: command not found)
MYSQL_USER="ExtensionSystem"
MYSQL_DATABASE="extensionsystem"
MYSQL_PASSWORD=""
if [ -f .env ]; then
  MYSQL_USER="$(grep -E '^MYSQL_USER=' .env | head -1 | cut -d= -f2- | tr -d '"' || true)"
  MYSQL_DATABASE="$(grep -E '^MYSQL_DATABASE=' .env | head -1 | cut -d= -f2- | tr -d '"' || true)"
  MYSQL_PASSWORD="$(grep -E '^MYSQL_PASSWORD=' .env | head -1 | cut -d= -f2- | tr -d '"' || true)"
  MYSQL_USER="${MYSQL_USER:-ExtensionSystem}"
  MYSQL_DATABASE="${MYSQL_DATABASE:-extensionsystem}"
fi
if [ -n "${MYSQL_PASSWORD}" ]; then
  mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e \
    "ALTER TABLE tools ADD COLUMN cookie_jar_mode ENUM('auto','browser','extension_only') NOT NULL DEFAULT 'auto' AFTER inject_strategy;" \
    2>/dev/null && echo "cookie_jar_mode: added" || echo "cookie_jar_mode: already present / skipped"
fi

# Always install devDeps (tsc) even if shell has NODE_ENV=production
NODE_ENV=development npm ci --include=dev
npm run build -w @oneclk/shared
npm run build -w @oneclk/crypto
npm run build -w @oneclk/api
# Admin public env (panel host)
mkdir -p apps/admin
cat > apps/admin/.env.production <<'EOF'
NEXT_PUBLIC_API_BASE=https://panel.1clkaccess.store
EOF
npm run build -w @oneclk/admin

pm2 restart oneclk-api oneclk-admin || {
  echo "pm2 restart failed — check: pm2 status"
  exit 1
}
sleep 2
curl -sS http://127.0.0.1:4000/health || true
echo
# Re-apply reverse proxy after aaPanel updates (no DB touch)
if [ -f scripts/server-repair-panel-proxy.sh ]; then
  bash scripts/server-repair-panel-proxy.sh || true
fi
echo "OK — now regenerate ToolsMandi ZIP in panel: My extension → Save & download ZIP"
echo "Or: POST /api/resellers/<id>/generate-extension (logged-in admin)"

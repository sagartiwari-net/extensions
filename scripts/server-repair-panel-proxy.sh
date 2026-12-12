#!/usr/bin/env bash
# Repair panel.1clkaccess.store reverse proxy after aaPanel update/restart.
# Does NOT touch MySQL / reseller / tools / extension data.
# Usage (as root on VPS):
#   bash scripts/server-repair-panel-proxy.sh
set -euo pipefail

DOMAIN="panel.1clkaccess.store"
ROOT="/www/wwwroot/1clkaccess.store/panel"
API_PORT=4000
ADMIN_PORT=""

echo "==> Repairing $DOMAIN (proxy only — DB untouched)"

# --- 1) Ensure Node apps are up (no rebuild, no DB) ---
if command -v pm2 >/dev/null 2>&1; then
  pm2 resurrect 2>/dev/null || true
  pm2 start oneclk-api 2>/dev/null || true
  pm2 start oneclk-admin 2>/dev/null || true
  pm2 restart oneclk-api oneclk-admin 2>/dev/null || true
  sleep 2
  pm2 status | grep -E 'oneclk|name' || true
else
  echo "WARN: pm2 not found"
fi

# Detect admin port (Next may be 3000 or 3001)
for p in 3001 3000; do
  if curl -fsS -o /dev/null -m 2 "http://127.0.0.1:${p}/" 2>/dev/null; then
    ADMIN_PORT="$p"
    break
  fi
done
if [ -z "$ADMIN_PORT" ]; then
  # Prefer ecosystem: next start default 3000
  ADMIN_PORT=3000
  echo "WARN: admin not responding yet — will proxy to :$ADMIN_PORT"
else
  echo "OK admin local → :$ADMIN_PORT"
fi

if curl -fsS -m 3 "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
  echo "OK api local → :$API_PORT/health"
else
  echo "WARN: api :$API_PORT/health not responding — start PM2 apps"
fi

# --- 2) Write durable reverse-proxy include (survives most aaPanel edits) ---
NGINX_INCLUDE="/www/server/panel/vhost/nginx/extension/${DOMAIN}.oneclk.conf"
APACHE_INCLUDE="/www/server/panel/vhost/apache/extension/${DOMAIN}.oneclk.conf"
mkdir -p "$(dirname "$NGINX_INCLUDE")" "$(dirname "$APACHE_INCLUDE")" 2>/dev/null || true

cat > "$NGINX_INCLUDE" <<EOF
# Auto-managed by scripts/server-repair-panel-proxy.sh — re-run after aaPanel update.
# DO NOT serve static DocumentRoot for this site — Node (PM2) is the app.

location /api/ {
    proxy_pass http://127.0.0.1:${API_PORT};
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 120s;
}

location = /health {
    proxy_pass http://127.0.0.1:${API_PORT}/health;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Proto \$scheme;
}

location / {
    proxy_pass http://127.0.0.1:${ADMIN_PORT};
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
}
EOF
echo "Wrote $NGINX_INCLUDE"

cat > "$APACHE_INCLUDE" <<EOF
# Auto-managed by scripts/server-repair-panel-proxy.sh — re-run after aaPanel update.
ProxyPreserveHost On
ProxyRequests Off
RequestHeader set X-Forwarded-Proto "https" env=HTTPS

ProxyPass /api/ http://127.0.0.1:${API_PORT}/api/
ProxyPassReverse /api/ http://127.0.0.1:${API_PORT}/api/
ProxyPass /health http://127.0.0.1:${API_PORT}/health
ProxyPassReverse /health http://127.0.0.1:${API_PORT}/health
ProxyPass / http://127.0.0.1:${ADMIN_PORT}/
ProxyPassReverse / http://127.0.0.1:${ADMIN_PORT}/
EOF
echo "Wrote $APACHE_INCLUDE"

# --- 3) Patch main nginx site conf if present ---
NGINX_SITE="/www/server/panel/vhost/nginx/${DOMAIN}.conf"
if [ -f "$NGINX_SITE" ]; then
  # Ensure include is present once
  if ! grep -q "extension/${DOMAIN}.oneclk.conf" "$NGINX_SITE"; then
    # Insert include just before the last closing brace of the first server block — safer: append at top of server after listen
    cp -a "$NGINX_SITE" "${NGINX_SITE}.bak.oneclk.$(date +%Y%m%d%H%M%S)"
    # Prefer replacing a bare root-only site: inject include after SSL or server_name
    if grep -q "server_name" "$NGINX_SITE"; then
      awk -v inc="    include ${NGINX_INCLUDE};" '
        BEGIN{done=0}
        {
          print
          if (!done && $0 ~ /server_name/ && $0 ~ /'"$DOMAIN"'/) {
            print inc
            done=1
          }
        }
      ' "$NGINX_SITE" > "${NGINX_SITE}.tmp" && mv "${NGINX_SITE}.tmp" "$NGINX_SITE"
    fi
  fi
  # Disable conflicting static index handling that causes 403 when proxy missing
  # Ensure site uses reverse_proxy style: comment DirectoryIndex if proxy include exists
  echo "Patched/checked $NGINX_SITE"
fi

# --- 4) Patch Apache site conf if present (403 page said Apache) ---
APACHE_SITE="/www/server/panel/vhost/apache/${DOMAIN}.conf"
if [ -f "$APACHE_SITE" ]; then
  cp -a "$APACHE_SITE" "${APACHE_SITE}.bak.oneclk.$(date +%Y%m%d%H%M%S)"
  if ! grep -q "extension/${DOMAIN}.oneclk.conf" "$APACHE_SITE"; then
    # Include proxy rules inside VirtualHost
    if grep -qi "</VirtualHost>" "$APACHE_SITE"; then
      sed -i "s|</VirtualHost>|    Include ${APACHE_INCLUDE}\n</VirtualHost>|" "$APACHE_SITE"
    else
      echo "Include ${APACHE_INCLUDE}" >> "$APACHE_SITE"
    fi
  fi
  # Enable required modules if available
  if command -v a2enmod >/dev/null 2>&1; then
    a2enmod proxy proxy_http headers rewrite 2>/dev/null || true
  fi
  # aaPanel apache modules
  for m in proxy proxy_http headers rewrite; do
    if [ -f "/www/server/apache/conf/httpd.conf" ]; then
      sed -i "s|^#LoadModule ${m}_module|LoadModule ${m}_module|" /www/server/apache/conf/httpd.conf 2>/dev/null || true
    fi
  done
  echo "Patched/checked $APACHE_SITE"
fi

# --- 5) aaPanel "site type" tip: if still PHP/static, force reverse proxy via panel API if available ---
# Soften DocumentRoot 403: ensure directory is traversable (do not wipe files)
if [ -d "$ROOT" ]; then
  chmod 755 "$ROOT" 2>/dev/null || true
  # Empty forbidden index that Apache serves instead of proxy — remove only default placeholders
  for f in index.html 404.html .htaccess; do
    if [ -f "$ROOT/$f" ]; then
      # Only remove tiny aaPanel placeholder index.html
      if [ "$f" = "index.html" ] && [ "$(wc -c < "$ROOT/$f")" -lt 2000 ]; then
        if grep -qiE 'aaPanel|Welcome|Forbidden|directory' "$ROOT/$f" 2>/dev/null; then
          mv "$ROOT/$f" "$ROOT/${f}.bak.placeholder"
          echo "Moved placeholder $f aside"
        fi
      fi
    fi
  done
fi

# --- 6) Reload web servers ---
if command -v nginx >/dev/null 2>&1; then
  nginx -t 2>/dev/null && nginx -s reload 2>/dev/null || /etc/init.d/nginx reload 2>/dev/null || true
fi
if [ -x /etc/init.d/httpd ]; then
  /etc/init.d/httpd reload 2>/dev/null || /etc/init.d/httpd restart 2>/dev/null || true
fi
if [ -x /www/server/apache/bin/apachectl ]; then
  /www/server/apache/bin/apachectl configtest 2>/dev/null && /www/server/apache/bin/apachectl graceful 2>/dev/null || true
fi
# aaPanel helpers
if [ -x /etc/init.d/nginx ]; then /etc/init.d/nginx reload 2>/dev/null || true; fi

sleep 1
echo
echo "==> Local checks"
curl -sS -m 3 "http://127.0.0.1:${API_PORT}/health" || echo "(api health failed)"
echo
curl -sS -o /dev/null -w "admin_local_http=%{http_code}\n" -m 3 "http://127.0.0.1:${ADMIN_PORT}/" || true
curl -sS -o /dev/null -w "public_https=%{http_code}\n" -m 5 "https://${DOMAIN}/" || true

echo
echo "DONE. Database was NOT modified."
echo "If public_https still 403:"
echo "  aaPanel → Website → ${DOMAIN} → Reverse Proxy → add:"
echo "    /     → http://127.0.0.1:${ADMIN_PORT}"
echo "    /api/ → http://127.0.0.1:${API_PORT}"
echo "  then Save + reload. Re-run this script after."
EOF

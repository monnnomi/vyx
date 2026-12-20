#!/bin/sh
# Installs one packaged VYX AI release on the Zomro server,
# switches /opt/vyx/current and rolls back if the health checks fail.
# Used by deploy.sh (from the Mac) and autodeploy.sh (on the server).
# Usage: release.sh <release-id> <archive.tar.gz>
set -eu
release=$1
archive=$2
old=$(readlink -f /opt/vyx/current)
new=/opt/vyx/releases/$release
mkdir -p "$new"
tar --no-same-owner -xzf "$archive" -C "$new"
cd "$new"
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
# Mac-created assets can have mode 0600. The app needs read access to every
# packaged file, while deployment code remains owned and writable by root.
# Runtime secrets and private uploads are outside this release directory.
chown -R root:vyx "$new"
chmod -R g-w "$new"
chmod -R g+rX "$new"
node --env-file=/etc/vyx/vyx.env scripts/check-x-config.mjs
node --env-file=/etc/vyx/vyx.env scripts/check-runtime.mjs
ln -s "$new" /opt/vyx/current.next
mv -Tf /opt/vyx/current.next /opt/vyx/current
systemctl restart vyx
for attempt in 1 2 3 4 5 6 7 8 9 10; do
 if curl -fsS http://127.0.0.1:4173/healthz >/dev/null &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/ &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/news &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/reviews &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/guides &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/tools &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/api-access &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/ai-platform.css &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/editor &&
    curl -fsS -o /dev/null http://127.0.0.1:4173/sitemap.xml &&
    [ "$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:4173/topics)" = 410 ] &&
    [ "$(curl -sS -o /dev/null -w '%{http_code}' 'http://127.0.0.1:4173/api/vyx?action=topics')" = 410 ]; then
  if sh scripts/retire-community.sh && sh scripts/install-runtime-checks.sh; then
   sh scripts/install-news-telegram.sh || echo 'VYX Telegram notifications require configuration' >&2
   echo 'VYX AI release is healthy; community routes and workers are retired'; exit 0
  fi
 fi
 sleep 1
done
ln -s "$old" /opt/vyx/current.rollback
mv -Tf /opt/vyx/current.rollback /opt/vyx/current
systemctl restart vyx
printf '%s\n' 'Health check failed; previous release restored' >&2
exit 1

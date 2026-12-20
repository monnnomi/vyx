#!/bin/sh
set -eu
if ! node scripts/configure-news-telegram.mjs; then
 echo 'VYX news Telegram notifications: private bot chat configuration unavailable' >&2
 exit 1
fi
for unit in vyx-news-telegram.service vyx-news-telegram.timer; do
 install -m 644 "deploy/zomro/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable --now vyx-news-telegram.timer >/dev/null
systemctl start --no-block vyx-news-telegram.service

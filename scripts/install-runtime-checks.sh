#!/bin/sh
set -eu
install -d -m 700 /var/backups/vyx-editorial
for unit in vyx-health.service vyx-health.timer vyx-editorial-backup.service vyx-editorial-backup.timer; do
 install -m 644 "deploy/zomro/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable --now vyx-health.timer vyx-editorial-backup.timer >/dev/null

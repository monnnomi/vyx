#!/bin/sh
# Keep backup and deployment running; the removed product has no background jobs.
set -eu
for feature in farm news tournament token-seasons; do
 timer="vyx-$feature.timer"
 service="vyx-$feature.service"
 if systemctl cat "$timer" >/dev/null 2>&1; then
  systemctl disable --now "$timer"
 fi
 if systemctl cat "$service" >/dev/null 2>&1; then
  systemctl stop "$service"
 fi
done

#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
config=${VYX_SSH_CONFIG:-.data/zomro/ssh_config}
target=vyx-zomro
release=$(date -u +%Y%m%dT%H%M%SZ)
archive=$(mktemp /tmp/vyx-release.XXXXXX)
trap 'rm -f "$archive"' EXIT
node scripts/package-ai-release.mjs "$archive"
scp -F "$config" "$archive" "$target:/root/vyx-release-$release.tar.gz"
scp -F "$config" deploy/zomro/release.sh "$target:/root/vyx-release-$release.sh"
ssh -F "$config" "$target" sh "/root/vyx-release-$release.sh" "$release" "/root/vyx-release-$release.tar.gz"
# One-time and idempotent: server-side autodeploy from GitHub.
sh deploy/zomro/setup-automation.sh "$config" "$target" || echo "Automation setup did not finish. The release itself is live; run deploy again to retry."

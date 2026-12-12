#!/bin/bash
# Deploy the standalone Web client only. Keep the existing cloud API and Mac channel.
set -euo pipefail
cd "$(dirname "$0")/.."
target=${XX_OPS_SSH:-$(cat .ops-local/ops-target)}
[[ -n "$target" && "$target" != -* && "$target" != *[[:space:]]* ]]
remote=(ssh -o StrictHostKeyChecking=yes -o BatchMode=yes "$target")
root=/var/lib/docker/volumes/qr-ordering_caddy_config/_data/xiuxian
# Only verified images use COS. The worker, application and API stay on the install origin.
cos=$(node -p 'require("./apps/web/cos-published.json").origin')
VITE_API_BASE_URL='' VITE_STATIC_ORIGIN="$cos" VITE_IMAGE_ORIGIN='' COS_PUBLISHED_ONLY=1 \
  VITE_LOCAL_SCRIPTS=1 VITE_ART_ON_DEMAND=1 pnpm --filter web build
rules=$(node -p 'require("./packages/shared/config/gameRelease.json").rulesVersion')
health=$("${remote[@]}" 'curl -fsS http://127.0.0.1:8080/health')
node -e 'if(JSON.parse(process.argv[1]).gameRulesVersion!==process.argv[2])throw Error("游戏规则与服务器不一致")' "$health" "$rules"
cd apps/web/dist
release=$(shasum -a 256 game-sw.js manifest.webmanifest game-*.png | shasum -a 256 | cut -c1-16)
dest="$root/$release"
"${remote[@]}" "mkdir -p $root; test ! -d $dest || exit 0; mkdir -p $dest.partial"
if ! "${remote[@]}" "test -d $dest"; then
  links=()
  if "${remote[@]}" "test -d $root/current"; then links=("--link-dest=$root/current"); fi
  rsync -rltzc -e 'ssh -o StrictHostKeyChecking=yes -o BatchMode=yes' ${links[@]+"${links[@]}"} ./ "$target:$dest.partial/"
  "${remote[@]}" "mv -T $dest.partial $dest"
fi
"${remote[@]}" "cd $root && ln -s $release next-$release && mv -Tf next-$release current"
echo "iPhone Web $release"

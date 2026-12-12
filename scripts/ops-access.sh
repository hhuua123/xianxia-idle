#!/usr/bin/env bash
# The live console is reached via SSH. No remote credentials in this repository.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
mkdir -p .ops-local
target="${XX_OPS_SSH:-}"
if [[ -z "$target" && -f .ops-local/ops-target ]]; then target=$(cat .ops-local/ops-target); fi
if [[ -z "$target" || "$target" == -* || "$target" =~ [[:space:]] ]]; then
  echo '请用 XX_OPS_SSH 指定已核验的 SSH 目标' >&2
  exit 1
fi
socket=".ops-local/ssh-ops-$(printf '%s' "$target" | shasum | cut -c1-10)"
options=(-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -S "$socket")
connected() { ssh "${options[@]}" -O check "$target" >/dev/null 2>&1; }
case "${1:-connect}" in
  connect)
    if ! connected; then
      if lsof -nP -iTCP:5192 -sTCP:LISTEN >/dev/null; then echo '5192 端口已被其他服务占用' >&2; exit 1; fi
      ssh "${options[@]}" -fNTM -o ExitOnForwardFailure=yes -o ServerAliveInterval=45 \
        -L localhost:5192:127.0.0.1:18081 "$target"
    fi
    curl --noproxy '*' -fsS --max-time 8 http://localhost:5192/admin.html | grep -q '运营管理台'
    echo 'SSH 隧道已连接 http://localhost:5192/admin.html'
    ;;
  key)
    connected || { echo '请先运行 pnpm ops:connect' >&2; exit 1; }
    command -v pbcopy >/dev/null
    secret=$(ssh "${options[@]}" "$target" "sed -n 's/^OPS_ADMIN_KEY=//p' /opt/xianxia-idle/.env")
    [[ "$secret" =~ ^[0-9a-f]{64}$ ]] || { echo '未获取有效的管理密钥' >&2; exit 1; }
    printf '%s' "$secret" | pbcopy
    unset secret
    echo '管理密钥已复制，请只在隧道内的管理台粘贴。登录后请清空剪贴板。'
    ;;
  disconnect) if connected; then ssh "${options[@]}" -O exit "$target"; fi ;;
  *) exit 2 ;;
esac

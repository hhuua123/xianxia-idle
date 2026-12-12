# iPhone 安装与发布

Safari 打开 https://xiuxian.hhuua.cloud/ ，共享 → 添加到主屏幕 → 作为网页 App 打开 → 添加。从图标进入后使用原云端账号，线路留空。网页版沿用登录页标题「凡人修行路」，桌面图标名为「川国修仙录」。离线缓存仅供加载界面，登录和结算需要联网。

## 发布

在准备发布的干净代码版本上运行 `scripts/publish-iphone.sh`。使用与运营脚本相同的本地 .ops-local/ops-target 或 XX_OPS_SSH。脚本发布当前工作树的 Web 构建，先确认服务端规则一致。玩法改动需另行发布配套后端。Mac 底包及签名更新通道独立。请勿直接用桌面包或 COS 全远端构建覆盖此站点。

- 同机 Caddy 的新增站点见 docker/iphone.caddy，宿主机 /opt/qr-ordering/web/Caddyfile 和运行容器都需保留该段。重建网桥时重新核对宿主机网关地址。重发点餐服务覆盖配置时需保留这段转发。
- 版本目录位于 Caddy 的 /config/xiuxian 下，通过 current 相对软链接切换。回退时确认旧版与云端规则兼容，再原子切回对应目录。定期核查磁盘占用，保留最近可用版本。
- 游戏入口和更新脚本重新验证，构建后的 JS、CSS 逐文件校验。只有全部通过才会进入待更新状态。图片沿用游戏的版本化缓存。服务端接口不进入离线缓存。
- 手机安装包使用 `apps/web/cos-published.json` 中已核实的 COS 图片。未上传的图片和游戏脚本、样式、更新文件留在本站。登录后只请求当前界面需要的素材。安装站点未加入 COS 的跨域读取名单，设置里的「预存素材」从本站逐张读取可写入本机缓存的图片。切到后台或等待结算时暂停发起下一张，重启只恢复已存内容。
- 首次安装后，启动、回前台及前台定时检查，不在游戏中强制重载。登录页或设置可手动检查并更新，切换前复用云端保存检查。完全关闭所有游戏窗口后，浏览器可自动启用已就绪版本。若新版无法挂载，15 秒后可尝试切回上一份缓存，或打开 /?previous=1 。系统清理缓存后需要联网重新下载。
- 验证命令为 `pnpm --filter web build` 后运行 `node apps/web/pwa/smoke.mjs`。加 WEBKIT=1 使用 WebKit。追加正式网址可只读验证线上入口，不提交账号或写入游戏进度。
- 按发布脚本的构建参数生成安装包后，在 `apps/web` 下执行 `E2E_PREVIEW_DIR="$PWD/dist" E2E_IPHONE_COS=1 pnpm exec playwright test phoneInstall.spec.ts --browser=webkit`。该测试使用隔离账号，需能直连 COS。另用主屏幕图标启动真机，检查顶部状态栏、底部手势区和页面拖动。

## 内测私网

在 /opt/xianxia-private 运行 docker/iphone-private 内的 Compose 配置。bin 目录使用已核验 SHA-256 的 Tailscale Linux amd64 1.106.5 官方静态程序，state 目录仅保留在服务器，禁止复制或提交。容器使用用户态网络，不设置子网路由、出口节点、主机网络或 Funnel。游戏容器只在共享网络命名空间的 127.0.0.1:8181 监听，读取与正式站相同的 current 链接。API 代理使用当前 Docker 主机网关 172.17.0.1:8080。若重建网络，先核对网关，并一起重建两个容器。

在上述目录运行 `docker compose exec vpn tailscale serve status` 查看私网地址。登录设备并启用 Serve 后，使用 `docker compose exec vpn tailscale serve --bg --https=443 http://127.0.0.1:8181`。仅限获得私网访问权限的设备。手机需保持 Tailscale 已连接，首次从主屏幕打开后再登录。切换到正式域名前先完成云端同步，新域名需要重新添加图标和登录。停用私网时可在该目录执行 `docker compose down`，不影响独立运行的游戏后端。

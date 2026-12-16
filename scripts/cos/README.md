# 游戏 Web 静态资源

上海标准桶 xianxia-web-assets-1254088079 保持私有。GameAssetsRead 只允许匿名 GetObject、HeadObject 读取 assets/*。CORS 来源为游戏的完整 origin，允许 GET、HEAD。更换游戏域名时同步更新 CORS。文件知道地址即可下载，注意公网流量费。

在仓库根目录，使用和部署环境相同的 API、规则生效时间等构建参数。

```sh
export VITE_STATIC_ORIGIN=https://xianxia-web-assets-1254088079.cos.ap-shanghai.myqcloud.com
export GAME_ORIGIN=https://xiuxian.hhuua.cloud
pnpm --filter web build
release=".ops-local/cos-$(date +%s)"
node scripts/cos/assets.mjs prepare apps/web/dist "$release"
```

只把输出目录中的 assets 文件夹拖入桶根目录，保留 img 子目录。不要上传 manifest.json、管理端、HTML 或环境文件。增量发布可在 prepare 最后追加上次已验证的 manifest.json 路径。

```sh
node scripts/cos/assets.mjs verify apps/web/dist
```

校验会下载全部资源检查跨域、类型和内容。通过后将同一构建的 index.html 和 materials.html 发布到游戏 Nginx。Docker 构建时可从待发布镜像的 /usr/share/nginx/html 提取同一份产物用于准备和校验。只设置构建参数不会自动上传。管理端仍使用同源资源。切换为 CDN 时更换 VITE_STATIC_ORIGIN 后重新构建。

安装 Chrome 后执行 `node scripts/cos/browser.mjs apps/web/dist`，用本地入口在游戏来源下验证实际 COS 请求。发布后执行 `node scripts/cos/browser.mjs`，检查线上登录页、图鉴和渡劫预览。两次测试均使用独立浏览器上下文。

早期开发频繁修改脚本时，可在构建、准备、校验和浏览器测试时统一设置 `VITE_LOCAL_SCRIPTS=1`。此时 JS 随游戏 Nginx 发布，CSS 和图片继续走 COS。恢复全量直连时清空该变量并重新构建。

### 增量发布

当新图片尚未上传时，构建时设置 `COS_PUBLISHED_ONLY=1` 并指定 `VITE_STATIC_ORIGIN`。仅使用 `apps/web/cos-published.json` 记录的已验证对象，其他图片带内容版本号走同源，CSS 与 JS 也走同源。全量上传并验证后才刷新此清单。混合模式用相同环境变量运行 `node scripts/cos/browser.mjs` 检查线上入口。全远端发布工具仅适用于完整上传模式。

桌面 Web 首次登录后分四路下载图片，按版本化 URL 写入 IndexedDB。触屏客户端及设置了 `VITE_ART_ON_DEMAND=1` 的 iPhone 安装包按需加载，不自动预存全库。只有玩家在设置中点「预存素材」才逐张读取并缓存，允许暂停、继续或重试。游戏正在同步或页面隐藏时，暂缓下一张请求。CSS 引用的背景图仍使用 HTTP 缓存。

iPhone 发布脚本使用混合模式。页面展示使用 COS 直链。预存需要由脚本读取图片内容，当前安装站点没有对应的 COS 跨域读取权限，这一步使用安装站点自带的同版本文件。若更换安装来源或改用 COS 预存，应先以实际安装站点的 Origin 核对 CORS 响应，再同步调整 `imageDownload.ts` 的预存来源。

# 游戏 Web 静态资源

上海标准桶 xianxia-web-assets-1254088079 保持私有。GameAssetsRead 只允许匿名 GetObject、HeadObject 读取 assets/*。CORS 来源为游戏的完整 origin，允许 GET、HEAD。更换游戏域名时同步更新 CORS。文件知道地址即可下载，注意公网流量费。

在仓库根目录，使用和部署环境相同的 API、规则生效时间等构建参数。

```sh
export VITE_STATIC_ORIGIN=https://xianxia-web-assets-1254088079.cos.ap-shanghai.myqcloud.com
export GAME_ORIGIN=http://110.42.189.171:8080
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

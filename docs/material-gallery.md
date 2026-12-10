# 素材图鉴（独立开发测试页）

入口：[http://localhost:5190/materials.html](http://localhost:5190/materials.html)。沿用 `pnpm dev:web`，无需另启游戏后端。该入口独立加载，不导入游戏、存档或同步模块。

## 使用

- 左侧按素材目录分类；搜索支持中文名称、文件名、目录路径及多个关键词。
- 点击图片查看大图、实际尺寸、文件大小、路径及引用线索，可复制路径或打开原图。
- 可切换宣纸、深墨和透明棋盘预览底色。每批展示 60 张，继续展示或搜索可访问全部素材。
- 本页是桌面 Web 开发工具。

## 自动维护

`apps/web/materialCatalog.ts` 在开发和构建时递归扫描 `apps/web/public` 的 PNG、WebP、SVG、JPEG、GIF、AVIF、ICO 图片。`assets` 下一级目录自动成为分类；新目录没有中文标签时直接显示目录名，不需要登记文件列表。

新增、删除、替换图片或修改相关配置后，已打开的开发素材页自动更新。构建通过 `pnpm build:web` 同时产出 `index.html` 和 `materials.html`；静态构建是构建时快照，后续新增素材需重新构建。

名称优先使用对应领域配置（例如境界来自 `realms.json`、妖兽来自 `bestiary.json`），其次读取无歧义配置名称或图片对应记录的名称，缺少名称时显示文件名。新图片无需补配置也能显示；希望显示业务名称时，应在其原有业务配置中命名。

引用状态仅为静态线索：

- **检测到引用**：源码或配置中找到图片路径，包括配置基目录加文件名。
- **动态引用推测**：配置有对应名称，代码通过模板字符串使用该素材目录。
- **目录收录**：图片存在，暂未匹配到上述线索。不能据此断定未使用或直接删除。

默认展示全部目录图片，包含缩略图与历史版本，避免遗漏动态拼接路径使用的素材。目录中没有静态文件的 CSS 绘图和远程图片不属于本页范围。

## 检查

```sh
pnpm typecheck
pnpm test
pnpm build:web
PLAYWRIGHT_CHANNEL=chrome pnpm --filter @xianxia/web exec playwright test --config playwright.materials.config.ts
```

独立浏览器检查使用测试端口 5186，不读取用户日常游戏存档，也不需要后端。桌面证据位于 `docs/material-gallery-evidence/1280*.png`。

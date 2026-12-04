# 首页改版 P1 / P2 美术素材清单与 GPT 提示词

- 依据：[首页改版方案](homepage-redesign-proposal.md) §4、§5，[美术规范](art_spec.md) §1–§4。
- 用途：交给 GPT（美术角色）逐张生成。每条提示词都可以单独复制使用，风格锚点已经拼在里面。
- 范围：只列 P1、P2。P3 开局仪式（测灵石演出等）等方案确认后再补。

## 0. 先读：通用要求

### 0.1 保持风格一致的做法

1. **每开一个新的 GPT 对话，先上传两张参考图**：`apps/web/public/assets/ui/lobby_bg.webp`（大厅底图）和 `apps/web/public/assets/realm/realm_mortal.webp`（凡人打坐图），并说一句：

   ```text
   These two images are the style reference for this whole session. Match their ink-wash linework, muted palette, paper texture and level of detail exactly.
   ```

2. 同一组素材（例如 B1 的四个时段、B3 的四件场景物件）尽量**在同一个对话里连续生成**，风格更统一。
3. 需要“在原图基础上改”的素材（B2、B6），一定**上传原图后用编辑方式生成**，不要重新画。

### 0.2 格式与体积

| 类型 | 生成尺寸（GPT） | 交付格式 | 体积上限 |
| --- | --- | --- | --- |
| 横版场景 | 1536×1024 | WebP，导出 1920×1280 | ≤ 200KB |
| 竖版场景 | 1024×1536 | WebP，导出 1080×1620 | ≤ 200KB |
| 透明底物件 / 人物 | 1024×1024 或 1024×1536 | 透明底 WebP（或 PNG） | ≤ 150KB |
| 小图标 | 1024×1024 | 透明底 PNG，导出 128×128 | ≤ 30KB |

- **透明底**：提示词里已要求透明背景。如果 GPT 给的不是透明底，就让它改成纯色底，再自己抠图。
- **零文字**：任何素材都不能出现汉字、英文、印章字、水印。出现了就重新生成（art_spec §4.1）。
- 新素材统一放在 `apps/web/public/assets/lobby/`（B6 例外，见对应条目）。

### 0.3 不需要美术的部分（前端用 CSS / SVG 实现）

灵气光点汇入、重伤褪色与衰朽变灰、晋升光晕扩散、入口悬停发光、解锁揭幕动画、日志淡入淡出、各素材的夜间压暗。这些都不用出图。

---

## 素材总表

| 编号 | 期 | 素材 | 文件 | 数量 | 优先级 |
| --- | --- | --- | --- | --- | --- |
| A1 | P1 | 灵气环笔触 | `lobby/qi_ring.webp` | 1 | 必需 |
| A2 | P1 | 寿元香炉 | `lobby/lifespan_censer.png` | 1 | 必需 |
| A3 | P1 | 寿元线香 | `lobby/lifespan_incense.png` | 1 | 必需 |
| A4 | P1 | 道途指引与待办小图标 | `lobby/hint_*.png` | 4 | 必需 |
| A5 | P1 | 修行日志纸条 | `lobby/journal_paper.webp` | 1 | 可选 |
| B1 | P2 | 大厅远景底图（白天） | `lobby/scene_day.webp`、`lobby/scene_day_portrait.webp` | 2 | 必需 |
| B2 | P2 | 远景底图晨 / 暮 / 夜 | `lobby/scene_{dawn,dusk,night}[_portrait].webp` | 6 | 必需 |
| B3 | P2 | 四大入口场景物件 | `lobby/prop_{cave,gate,map,manual}.webp` | 4 | 必需 |
| B4 | P2 | 未解锁云雾 | `lobby/veil_mist.webp` | 1 | 必需 |
| B5 | P2 | 前景松枝与雾带 | `lobby/fg_pine.webp`、`lobby/fg_mist.webp` | 2 | 可选 |
| B6 | P2 | 六境界主角透明抠图 | `realm/cutout/realm_*.webp` | 6 | **关键** |

合计必需 26 张、可选 3 张。**建议先做 B6**：它决定夜间圆盘问题能否根治，也决定主角能不能真正“站进”场景。

---

## P1 素材

### A1 灵气环笔触

- 文件：`lobby/qi_ring.webp`，透明底，1024×1024。
- 用途：围绕主角的修为进度环。前端用遮罩按进度逐段显示，所以笔触要**粗细均匀、首尾清晰、不要闭合**。

```text
A single circular ink-brush stroke (ensō) drawn in one continuous motion, starting at the top center and sweeping clockwise almost all the way around, leaving a small clean gap at the top. The stroke has even width (about 3% of the image), soft dry-brush edges and a subtle wash that fades from muted jade green (#2E7D6B) to pale antique gold (#B58938). Perfectly centered, the circle fills about 88% of the canvas. Modern minimalist Chinese ink-wash style, serene Xianxia mood, isolated on a fully transparent background, nothing else in the image. Strictly NO text, NO Chinese characters, NO seal stamps, NO splatter, NO watermarks.
```

### A2 寿元香炉

- 文件：`lobby/lifespan_censer.png`，透明底，生成 1024×1024，导出 256×256。
- 用途：寿元显示的底座，线香（A3）插在上面，随剩余寿元变短。

```text
A small antique tripod incense censer, front view, simple rounded bronze body with a muted celadon-jade patina and thin antique gold (#B58938) rim, a little bed of pale ash on top, no incense stick in it. Modern minimalist Chinese ink-wash (Guofeng) illustration, crisp delicate linework, flat-meets-watercolor minimal shading, centered, occupying the lower two thirds of the canvas with empty space above. Isolated on a fully transparent background. Strictly NO text, NO Chinese characters, NO calligraphy, NO smoke, NO table, NO watermarks.
```

### A3 寿元线香

- 文件：`lobby/lifespan_incense.png`，透明底，生成 1024×1536，裁成约 64×512 的竖条。
- 用途：前端按剩余寿元裁短，顶端加 CSS 火星和烟。

```text
A single straight, thin incense stick standing perfectly vertical in the exact center, filling the full height of the canvas from bottom edge to near the top. Muted reddish-brown stick with a slightly darker unburnt tip, very fine ink outline, subtle paper-like texture. Modern minimalist Chinese ink-wash style, flat-meets-watercolor shading. No censer, no ember, no smoke. Isolated on a fully transparent background. Strictly NO text, NO characters, NO watermarks.
```

### A4 道途指引与待办小图标（4 枚）

- 文件：透明底 PNG，导出 128×128。
- 用途：首页“道途指引”一栏左侧的提示图标。

| 文件 | 含义 | 替换下方提示词的 `[Icon subject here]` |
| --- | --- | --- |
| `lobby/hint_guide.png` | 道途指引（下一步目标） | `a small hanging paper lantern glowing softly, with a short tassel` |
| `lobby/hint_encounter.png` | 奇遇待选 | `a half-unrolled bamboo scroll with a faint jade glow rising from it` |
| `lobby/hint_harvest.png` | 洞府可收 | `a small woven bamboo basket filled with spirit herbs and one glowing stone` |
| `lobby/hint_retreat.png` | 出关纪要 | `a closed wooden meditation door with a round window and a thin wisp of incense smoke` |

通用提示词（art_spec §2.2 图标模板）：

```text
[Icon subject here], minimalist Chinese Xianxia flat vector emblem icon, refined ink lineart with subtle antique gold (#B58938) and jade (#2E7D6B) accents, centered composition, clean solid background (for transparent PNG extraction), high readability at small mobile sizes, strictly NO text, NO characters, NO shadows, NO clutter, NO watermarks.
```

> 四枚图标请在同一个对话里连续生成，并要求线条粗细与 `apps/web/public/assets/ui/sub_bag.png` 一致（可以上传这张图作参考）。

### A5 修行日志纸条（可选）

- 文件：`lobby/journal_paper.webp`，生成 1536×1024，裁成横条。
- 用途：日志文字流的底纸。不做的话前端用 CSS 纸纹代替。

```text
A long horizontal strip of handmade Chinese rice paper (xuan paper) seen straight on, warm beige (#F5F2EB) with very subtle fiber texture, softly deckled torn edges on the left and right, faint pale ink wash fading at the borders, the middle area plain and empty for text overlay. Strip occupies the middle third of the canvas height; everything above and below is fully transparent. Strictly NO text, NO characters, NO calligraphy, NO seal stamps, NO watermarks.
```

---

## P2 素材

### B1 大厅远景底图（白天，横版 + 竖版）

- 文件：`lobby/scene_day.webp`（1920×1280）、`lobby/scene_day_portrait.webp`（1080×1620）。
- 用途：替换现有 `ui/lobby_bg.webp`，作为主角和四个场景物件（B3）的舞台。
- **构图要求**：画面中央下部留出主角位置（空地 / 平台）；左右两侧中下部留出放洞府、石案的位置；远景右上或左上留出放山门的山峰。这些物件之后单独叠加，底图里**不要画**。

横版：

```text
A wide mountain landscape seen from a quiet cliff-top clearing at dawn-to-day light. Foreground: a flat, softly lit stone terrace in the lower center, completely empty, sized for a meditating figure to be placed later. Mid-ground: gentle pine slopes on the left and right with open empty ground where buildings will be added later. Background: layered misty peaks fading into pale sky, one prominent tall peak on the upper right with an empty, flat summit. Generous negative space, the upper half mostly soft sky and mist. Modern minimalist Chinese ink-wash (Guofeng) editorial illustration, serene Xianxia cultivation atmosphere, warm rice-paper beige background (#F5F2EB), subtle muted jade green (#2E7D6B) and antique gold (#B58938) accents, crisp delicate linework, flat-meets-watercolor minimal shading, clean composition, strictly NO people, NO buildings, NO text, NO Chinese characters, NO calligraphy, NO labels, NO UI borders, NO watermarks.
```

竖版（同一对话里接着生成）：

```text
Recompose the same landscape as a tall vertical image for a phone screen: keep the identical style, palette and lighting. Empty stone terrace in the lower-middle third for a meditating figure; misty pine slopes on both sides lower down with empty ground; the tall peak with an empty flat summit in the upper part; plenty of soft sky at the top for a title bar. Strictly NO people, NO buildings, NO text, NO characters, NO watermarks.
```

### B2 远景底图：晨 / 暮 / 夜（各横版 + 竖版，共 6 张）

- 文件：`lobby/scene_dawn.webp`、`lobby/scene_dusk.webp`、`lobby/scene_night.webp` 及对应 `_portrait`。
- **做法**：上传 B1 成品，用编辑方式生成。山形、构图、空位必须与 B1 完全一致，前端会做淡入淡出切换，位置一错就会“跳”。

```text
Edit this exact image. Keep every shape, mountain, terrace, slope, empty space and the composition identical; only change the time of day and lighting to: [TIME].
Keep the modern minimalist Chinese ink-wash style and paper texture. Strictly NO people, NO buildings, NO text, NO characters, NO watermarks.
```

把 `[TIME]` 依次换成：

| 时段 | `[TIME]` |
| --- | --- |
| 晨 | `early dawn, pale cool blue-grey mist with a faint warm peach glow along the horizon, low thin clouds between the peaks` |
| 暮 | `dusk, warm muted amber and soft vermilion (#B83B32 at low saturation) sky near the horizon, long soft shadows, mist turning golden` |
| 夜 | `deep night, ink-dark blue-green sky (#16181A to #1F2326), a thin crescent moon above the tall peak, cool silver moonlight on the terrace and mist, a few faint stars, overall low brightness but shapes still readable` |

### B3 四大入口场景物件（透明底，4 件）

- 文件：`lobby/prop_cave.webp`、`prop_gate.webp`、`prop_map.webp`、`prop_manual.webp`，透明底，1024×1024。
- 用途：替代现在的四个方形卡片，直接叠加在 B1 上，可点击、可悬停发光、未解锁时盖云雾（B4）。
- 要求：四件**透视一致（略高于平视的正面视角）**、光源一致（左上方柔光）、底部自然落地。前端会统一压暗做夜间效果。

通用后缀（拼在每条主体描述后面）：

```text
Modern minimalist Chinese ink-wash (Guofeng) editorial illustration, serene Xianxia atmosphere, muted palette on warm beige tones with subtle jade green (#2E7D6B) and antique gold (#B58938) accents, crisp delicate linework, flat-meets-watercolor minimal shading, soft light from the upper left, slightly elevated front view, the object grounded with a small patch of earth or stone at its base. Isolated on a fully transparent background, nothing else. Strictly NO people, NO text, NO Chinese characters, NO plaques with writing, NO calligraphy, NO watermarks.
```

| 文件 | 对应入口 | 主体描述 |
| --- | --- | --- |
| `prop_cave.webp` | 洞府 | `A small cultivator's cave dwelling carved into a mossy rock face, a simple thatched wooden eave over the round entrance, a paper lantern hanging beside it, a few stepping stones leading in, a little pine growing from the rock above.` |
| `prop_gate.webp` | 师门 | `A distant sect mountain gate: an elegant three-bay stone pailou archway with dark tiled roofs standing on a misty peak top, long stone stairs disappearing down into clouds, drawn small and far away with atmospheric haze.` |
| `prop_map.webp` | 地图 | `A low weathered stone table with a half-unrolled ancient map scroll on it showing only abstract ink mountains and rivers (no writing), a small brush resting on an ink stone, a jade paperweight holding one corner.` |
| `prop_manual.webp` | 功法 | `A small open bamboo bookcase with a few thread-bound books, stacked bamboo slips tied with cord and one softly glowing jade slip on top, sitting on a flat stone.` |

> 牌坊上不要出现匾额文字；如果 GPT 加了字，要求它把匾额改成空白。

### B4 未解锁云雾

- 文件：`lobby/veil_mist.webp`，透明底，生成 1536×1024。
- 用途：盖在尚未开放的场景物件上；解锁时前端让它散开。

```text
A soft, dense bank of drifting mist and clouds, roughly oval, thick and opaque in the center and gradually dissolving into transparency at all edges. Pale warm white with very subtle cool grey-green shading, gentle ink-wash cloud swirls. Modern minimalist Chinese ink-wash style. Isolated on a fully transparent background, nothing else. Strictly NO text, NO characters, NO watermarks.
```

### B5 前景松枝与雾带（可选）

- 文件：`lobby/fg_pine.webp`（透明底 1024×1024）、`lobby/fg_mist.webp`（透明底 1536×1024）。
- 用途：放在画面最前层制造景深，前端可以做轻微的视差移动。

```text
A single elegant pine branch entering the frame from the upper-left corner, sparse clusters of needles, gnarled thin branch, drawn in modern minimalist Chinese ink-wash style with muted jade-grey needles and soft brown bark, crisp delicate linework. The rest of the canvas is empty. Isolated on a fully transparent background. Strictly NO text, NO characters, NO seal stamps, NO watermarks.
```

```text
A long horizontal band of low drifting mist across the lower third of the canvas, soft and semi-transparent, pale warm white, fading out completely toward the top and both side edges. Modern minimalist Chinese ink-wash style. Fully transparent background everywhere else. Strictly NO text, NO characters, NO watermarks.
```

### B6 六境界主角透明抠图（关键）

- 文件：`realm/cutout/realm_mortal.webp`、`realm_body`、`realm_qi`、`realm_foundation`、`realm_jindan`、`realm_yuanying`，透明底，保持 1024×1024。
- 用途：主角脱离宣纸底，直接站在 B1 / B2 的平台上。夜间不再出现“亮圆盘”，晨昼暮夜都能用同一套人物。
- **做法**：逐张上传 `apps/web/public/assets/realm/` 里的原图，用编辑方式抠图。**人物、坐石、境界光效保持原样，不重画**。

```text
Edit this exact image: remove the entire paper background, the distant mountains and the mist. Keep ONLY the meditating figure, the rock they sit on, the small plants touching the rock, and any glowing aura, lotus platform, golden core or spirit light that belongs to the figure. Do not redraw, restyle, recolor or move anything that is kept; preserve every line and color exactly. Soft natural edges, no hard white outline, no halo of leftover paper color. Output on a fully transparent background. Strictly NO text, NO watermarks.
```

- 验收：放到深色背景上检查，边缘不能有一圈米色残边；境界光效（练气的青玉灵气、金丹的内丹等）要保留成半透明。
- 如果 GPT 抠图边缘不干净：可以改用专门的抠图工具处理原图，结果一样可用。

---

## 交付与验收清单

- [ ] 文件名、路径与上表一致；透明底素材在深色和浅色背景下都检查过边缘。
- [ ] 零文字：没有汉字、英文、匾额字、印章、水印。
- [ ] 风格与 `lobby_bg.webp`、`realm_mortal.webp` 一致，没有混入油画、二次元或 3D 风格。
- [ ] B1 / B2 同一组的山形和空位逐张对齐（可以叠在一起切换检查）。
- [ ] B3 四件物件透视、光源、线条粗细一致。
- [ ] 体积符合 §0.2 的上限。
- [ ] 交付时附一张预览图：B1 白天底图上摆好 B3 四件物件和 B6 凡人抠图，便于前端确认构图。

---

## 第一轮验收（素材包 `homepage_art_assets_draft.zip`，2026-12-03）

验收方式：逐张查看原图，核对尺寸、透明通道和体积；在浅色和深色背景上检查边缘；把新图标和现有 `sub_bag.png`、`stat_lifespan.png` 并排对比；查看包内的场景叠加预览。

### 结论：部分通过

| 编号 | 素材 | 结论 | 问题 |
| --- | --- | --- | --- |
| A2 | 寿元香炉 | **通过** | — |
| A3 | 寿元线香 | **通过** | — |
| A4 | 四枚小图标 | **通过** | 比现有图标稍丰富一些，但风格接近 `stat_lifespan.png`，浅色和深色背景下都清楚 |
| A1 | 灵气环 | **有条件通过** | 笔触粗细不太均匀，源图分辨率偏低。按 400px 左右显示可以接受；不理想时前端改用 SVG 实现 |
| A5 | 日志纸条（可选） | 不采用 | 两端带山竹装饰，不是素纸。改用 CSS 纸纹 |
| B1 | 白天底图 ×2 | **不通过** | ① 画了建筑（楼阁），提示词明确禁止；② 蓝天、高饱和、厚涂，和宣纸留白的极简水墨风格不符；③ 由拼图小块放大而来，明显模糊 |
| B2 | 晨 / 暮 / 夜 ×6 | **不通过** | 只是把 B1 整体调色，没有对应时段的光影；B1 不通过，B2 跟着作废 |
| B3 | 四件场景物件 | **不通过** | ① 放大模糊，透明边缘有锯齿；② 内容不符：洞府里有蓝色晶石、缺木檐和灯笼；山门带红绸和花纹匾额，也不在山顶；石案多了浑天仪；功法是一摞书，不是竹书架 |
| B4 | 未解锁云雾 | **不通过** | 中心太薄，盖不住下面的物件 |
| B5 | 前景松枝、雾带（可选） | 不采用 | 雾带画成了卷曲墨线，不是雾 |
| B6 | 凡人抠图 | **不通过** | 画质不错，但人物是重画的（发髻、坐石形状都变了），与站内其他页面使用的原图不一致；另外 5 个境界缺失 |

**可接入：** A1–A4 共 7 张，足够开始 P1。
**P2 暂时受阻：** B1–B4、B6 需要返工。

### 返工要点

1. **一次只出一张图。** 这一轮大部分问题都来自 GPT 先画一张“素材总览拼图”再裁切，导致分辨率不足和内容走样。每条提示词开头都要加上：

   ```text
   Generate exactly ONE image containing ONE single asset, at full resolution. Do NOT create a sheet, grid, collage, lineup or overview of multiple assets.
   ```

2. **B1 底图：** 在原提示词末尾追加：

   ```text
   The sky must be plain warm rice-paper beige (#F5F2EB), NOT blue. Keep saturation very low and the composition sparse, like the uploaded lobby_bg.webp reference: mostly empty paper with soft misty mountains. Absolutely NO architecture of any kind: no temples, pavilions, towers, gates, walls or roofs.
   ```

3. **B2 晨暮夜：** 必须等 B1 通过后，上传通过的 B1 用编辑方式生成，要有真实的光影变化（晨雾、暮光、月光），不能只整体调暗或调色。

4. **B3 四件物件：** 每件单独一个对话、单独出图，并按条追加修正：
   - 洞府：`No crystals, no blue glow inside the cave. It must have a thatched wooden eave over the entrance and a paper lantern hanging beside it.`
   - 山门：`Plain stone archway with dark tiled roofs only, NO red ribbons, NO decorated plaque, NO mountains inside the archway; it stands small on a misty peak top with long stairs going down into the clouds.`
   - 石案：`Only the stone table, the map scroll, a brush, an ink stone and a jade paperweight. NO armillary sphere or any other instrument.`
   - 功法：`It must be a small open bamboo bookcase with shelves, not a pile of books.`

5. **B4 云雾：** 追加：

   ```text
   The center must be completely opaque solid mist, so nothing behind it can be seen through; only the outer edges fade to transparent.
   ```

6. **B6 主角抠图：不要再用 GPT 重画。** GPT 的“编辑”实际上会重画人物。改为对 `apps/web/public/assets/realm/` 里的 6 张原图直接去背：
   - macOS：在访达中右键图片 → 快速操作 → 移除背景；或使用 Photoshop 的“移除背景”。
   - 这一轮 GPT 没有拿到另外 5 张原图（素材包说明里提到了），用工具处理就不存在这个问题。
   - 验收标准不变：放在深色背景上不能有米色残边，境界光效要保留成半透明。

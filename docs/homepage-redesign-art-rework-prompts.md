# 首页改版 P2 返工素材提示词（第二轮）

- 来源：[美术提示词](homepage-redesign-art-prompts.md) 末尾的第一轮验收结论。
- 本文每条提示词都**完整可直接复制**，已经把第一轮的修正要求合并进去，不需要再拼接。
- 返工范围：B1、B2、B3、B4、B6。A1–A4 已通过并已接入；A5、B5 不再需要。

## 使用步骤

1. 每个编号**单独开一个新的 GPT 对话**。
2. 对话开头先上传两张参考图：`apps/web/public/assets/ui/lobby_bg.webp`、`apps/web/public/assets/realm/realm_mortal.webp`，然后发送这句：

   ```text
   These two images are the style reference for this whole session. Match their ink-wash linework, muted palette, paper texture and level of detail exactly. In this session, every image you generate must contain exactly ONE asset at full resolution. Never create a sheet, grid, collage, lineup or overview of multiple assets.
   ```

3. 再发送对应编号的提示词。
4. 顺序：**先做 B1，B1 通过后再做 B2**（B2 必须在 B1 成品上编辑）。B3、B4、B6 可以同时进行。

| 编号 | 交付文件 | GPT 生成尺寸 | 导出 |
| --- | --- | --- | --- |
| B1 | `lobby/scene_day.webp`、`lobby/scene_day_portrait.webp` | 1536×1024、1024×1536 | 1920×1280、1080×1620，WebP ≤ 200KB |
| B2 | `lobby/scene_{dawn,dusk,night}.webp` 及 `_portrait` | 同 B1 | 同 B1 |
| B3 | `lobby/prop_{cave,gate,map,manual}.webp` | 1024×1024 | 透明底 WebP ≤ 150KB |
| B4 | `lobby/veil_mist.webp` | 1536×1024 | 透明底 WebP ≤ 150KB |
| B6 | `realm/cutout/realm_*.webp` ×6 | 不用 GPT | 透明底 WebP，保持 1024×1024 |

---

## B1 大厅远景底图（白天）

### B1-横版 `scene_day.webp`

```text
Generate exactly ONE single landscape image at full resolution, 1536x1024. Do NOT create a sheet, grid or collage.

A quiet cliff-top clearing in the mountains, painted as a sparse modern minimalist Chinese ink-wash (Guofeng) editorial illustration that matches the uploaded lobby_bg.webp reference.

Composition:
- Lower center: a flat, plain, empty stone terrace with soft edges, wide enough for one meditating figure to be placed later. No carvings, no rings, no patterns on it.
- Lower left and lower right: gentle slopes with a few sparse pines and open empty ground, left empty for objects to be added later.
- Upper right: one tall, slender misty peak with a small, flat, empty summit.
- Background: two or three layers of soft misty mountains fading into the paper.
- The whole upper half is mostly empty paper and thin mist.

Style and color:
- The sky is plain warm rice-paper beige (#F5F2EB). NOT blue, no blue sky, no colored clouds.
- Very low saturation: pale ink greys, faint muted jade green (#2E7D6B) on pines and distant hills, a touch of antique gold (#B58938) at most.
- Delicate crisp linework, flat-meets-watercolor minimal shading, subtle paper fiber texture, generous negative space.

Strictly NO architecture of any kind: no temples, pavilions, towers, gates, archways, walls, roofs, bridges or stairs. NO waterfalls. NO people, NO animals. NO text, NO Chinese characters, NO calligraphy, NO seal stamps, NO labels, NO borders, NO watermarks.
```

### B1-竖版 `scene_day_portrait.webp`（同一对话里接着发）

```text
Now generate exactly ONE new image, 1024x1536 portrait, of the SAME scene for a phone screen. Keep the identical style, palette, paper color, linework and lighting as the landscape you just made.

Vertical composition:
- Top fifth: almost empty paper sky (a title bar will sit here).
- Upper middle: the tall slender peak with a small flat empty summit, slightly right of center.
- Lower middle: the plain empty stone terrace, centered, for one meditating figure.
- Bottom: gentle slopes with sparse pines on both sides and open empty ground.

Sky stays plain warm rice-paper beige (#F5F2EB), not blue. Strictly NO architecture, NO waterfalls, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

验收要点：没有任何建筑、没有蓝天；整体比现在的 `lobby_bg.webp` 只多出“平台 + 坡地 + 一座高峰”，依旧以留白为主；放大到 100% 不糊。

---

## B2 晨 / 暮 / 夜（在通过的 B1 上编辑）

每个时段、横竖两版都要**上传对应的 B1 成品**再发提示词，共 6 次。只替换下面 `[TIME]` 段落。

```text
Edit the uploaded image. Output exactly ONE image at the same size.

Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty areas and the overall composition must stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: [TIME]

The light must look genuinely different (direction, color temperature, mist and shadows), not just a darker or tinted copy of the original. Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

| 时段 | 文件 | 替换 `[TIME]` 为 |
| --- | --- | --- |
| 晨 | `scene_dawn` | `Early dawn. Cool pale blue-grey mist lies low between the peaks; a faint warm peach glow rises along the horizon behind the distant mountains; the terrace is softly lit from the low left; thin wisps of fog drift across the slopes. Overall still light and airy, paper beige showing through.` |
| 暮 | `scene_dusk` | `Dusk. The sky near the horizon turns warm muted amber with a faint low-saturation vermilion (#B83B32) blush; the mist glows soft gold; long soft shadows fall from the pines toward the right; the tall peak is rim-lit on its left edge. Keep it gentle and low-saturation, never orange-neon.` |
| 夜 | `scene_night` | `Deep night. The paper becomes an ink-dark blue-green (#16181A to #1F2326); a thin crescent moon hangs above and slightly left of the tall peak; cool silver moonlight falls from the upper left onto the terrace, the pine tips and the peak's edge, leaving the rest in deep ink; the mist is faintly luminous silver-grey; a few sparse faint stars. Shapes stay readable but overall brightness is low.` |

验收要点：把 4 张同一版式的图叠在一起来回切换，山形和平台不能跳动；夜景要有月光照亮的高光面，不能只是整张调暗。

---

## B3 四大入口场景物件（每件一个对话）

透明底，1024×1024，物件占画面约 70%，底部落在一小块地面上。

### B3-洞府 `prop_cave.webp`

```text
Generate exactly ONE single object illustration, 1024x1024, fully transparent background. Do NOT create a sheet or collage.

A small cultivator's cave dwelling carved into a mossy grey rock face. Over the round cave entrance hangs a simple thatched wooden eave supported by two thin wooden posts. A small paper lantern hangs from the eave on the right side. Three or four flat stepping stones lead to the entrance. A small crooked pine grows from the top of the rock. The inside of the cave is in soft dark shadow.

NO crystals, NO gems, NO blue or colored glow inside the cave, NO magic light.

Modern minimalist Chinese ink-wash (Guofeng) illustration matching the uploaded references: delicate crisp linework, flat-meets-watercolor minimal shading, muted warm greys and beige with subtle jade green (#2E7D6B) moss and a touch of antique gold (#B58938) on the lantern. Soft light from the upper left, slightly elevated front view, grounded on a small patch of earth. Isolated on a fully transparent background, nothing else. Strictly NO people, NO text, NO Chinese characters, NO plaques with writing, NO seal stamps, NO watermarks.
```

### B3-师门 `prop_gate.webp`

```text
Generate exactly ONE single object illustration, 1024x1024, fully transparent background. Do NOT create a sheet or collage.

A distant sect mountain gate seen from far away: a small, elegant three-bay stone pailou archway with dark grey tiled roofs, standing on top of a narrow misty mountain peak. A long, thin stone stairway winds down from the archway and disappears into soft clouds at the bottom. The archway is drawn small, about one third of the image width, with atmospheric haze making it slightly pale.

The archway is plain stone: NO red ribbons, NO banners, NO colored decorations, NO decorated or carved plaque (if a plaque exists it is completely blank), NO mountains or scenery inside the archway openings — only empty air.

Modern minimalist Chinese ink-wash (Guofeng) illustration matching the uploaded references: delicate crisp linework, flat-meets-watercolor minimal shading, muted greys and beige with subtle jade green (#2E7D6B) on the peak's vegetation. Soft light from the upper left. The cloud base fades softly to transparency. Isolated on a fully transparent background, nothing else. Strictly NO people, NO text, NO Chinese characters, NO calligraphy, NO seal stamps, NO watermarks.
```

### B3-地图 `prop_map.webp`

```text
Generate exactly ONE single object illustration, 1024x1024, fully transparent background. Do NOT create a sheet or collage.

A low, weathered rectangular stone table. On it lies a half-unrolled ancient map scroll showing only abstract ink mountains and winding rivers (absolutely no writing or symbols). Beside the scroll: one calligraphy brush resting on a small ink stone, and one smooth jade paperweight holding down a corner of the map. Nothing else on the table.

NO armillary sphere, NO compass, NO globe, NO instruments, NO books, NO flowers.

Modern minimalist Chinese ink-wash (Guofeng) illustration matching the uploaded references: delicate crisp linework, flat-meets-watercolor minimal shading, muted warm greys and beige with a subtle jade green (#2E7D6B) paperweight and faint antique gold (#B58938) scroll rods. Soft light from the upper left, slightly elevated front view, grounded on a small patch of earth and grass. Isolated on a fully transparent background, nothing else. Strictly NO people, NO text, NO Chinese characters, NO seal stamps, NO watermarks.
```

### B3-功法 `prop_manual.webp`

```text
Generate exactly ONE single object illustration, 1024x1024, fully transparent background. Do NOT create a sheet or collage.

A small open bamboo bookcase with three shelves, standing on a flat stone. On the shelves: a few thread-bound books lying flat, rolled bamboo-slip scrolls tied with cord, and on the top shelf one single jade slip giving off a faint soft jade glow. The bookcase frame is made of visible bamboo poles.

It must be a bookcase with shelves — NOT a pile or stack of books on the ground. NO flowers, NO plum blossoms, NO pots.

Modern minimalist Chinese ink-wash (Guofeng) illustration matching the uploaded references: delicate crisp linework, flat-meets-watercolor minimal shading, muted warm bamboo beige and ink greys with subtle jade green (#2E7D6B) on the glowing slip. Soft light from the upper left, slightly elevated front view, grounded on the flat stone. Isolated on a fully transparent background, nothing else. Strictly NO people, NO text, NO Chinese characters, NO writing on spines, NO seal stamps, NO watermarks.
```

验收要点：四件放在一起看，透视（略高于平视的正面）、光源（左上）、线条粗细一致；放大到 100% 不糊，透明边缘在深色底上没有锯齿和白边。

---

## B4 未解锁云雾 `veil_mist.webp`

```text
Generate exactly ONE single image, 1536x1024, fully transparent background. Do NOT create a sheet or collage.

A thick, soft bank of drifting mist and clouds, roughly oval, filling about 75% of the canvas width. The entire central area is completely OPAQUE solid pale mist — nothing behind it could be seen through it. Only the outer edges break up into soft ink-wash cloud swirls and fade gradually to full transparency.

Color: pale warm white (#F5F2EB family) with very subtle cool grey-green shading in the folds of the clouds. Modern minimalist Chinese ink-wash style matching the uploaded references, soft and calm.

Isolated on a fully transparent background, nothing else. Strictly NO mountains, NO objects, NO text, NO characters, NO seal stamps, NO watermarks.
```

验收要点：放在任意 B3 物件上方，中心完全看不见下面的物件。

---

## B6 六境界主角透明抠图（不用 GPT）

GPT 的“编辑”会重画人物，第一轮已经证实。这一项改用去背工具处理原图，人物一笔不变。

1. 原图位置：`apps/web/public/assets/realm/` 下的 `realm_mortal`、`realm_body`、`realm_qi`、`realm_foundation`、`realm_jindan`、`realm_yuanying`（均为 `.webp`）。
2. 去背方式任选一种：
   - **macOS 访达**：选中图片 → 右键 → 快速操作 → 移除背景（会生成同名 PNG）。
   - **Photoshop**：图层 → 移除背景，再用“选择并遮住”把边缘收干净。
   - 其他抠图工具也可以，结果符合下面的验收要点即可。
3. **保留**：人物、坐石、贴着坐石的小植物、属于人物的光效（练气的青玉灵气、筑基的莲台、金丹的内丹虚影、元婴的光影）。**去掉**：宣纸底色、远山、雾。
4. 导出：透明底 WebP，保持 1024×1024，每张 ≤ 150KB，命名 `realm/cutout/realm_<境界>.webp`。

验收要点：

- 放在深色背景（#16181A）上检查，边缘不能有一圈米色残边。
- 光效保留成半透明，不能被抠掉，也不能带着一块米色底。
- 人物位置和大小与原图完全一致（前端会直接替换使用）。

---

## 第二轮验收（homepage_p2_rework_partial.zip）

本轮只交了 2 张图。

| 素材 | 结论 | 说明 |
| --- | --- | --- |
| B1 白天横屏 `lobby/scene_day.webp` | **通过（附带一条色调说明）** | 没有建筑、文字和蓝天。平台空旷，右上角是平顶高峰，松树稀疏。100% 放大看笔触清晰，风格和人物插画一致。天空纸色约 #F7E8D4，比界面底色 #F5F2EB 偏暖偏黄，但和境界插画的纸色（约 #F3E6D2）一致。接入时用 CSS 混合过渡到界面色，不必重画。 |
| B6 凡人抠图 `realm/cutout/realm_mortal.webp` | **基本通过，需小修** | 与原图逐像素比较，平均差约 2.7，说明是真抠图，人物没有被重画。深色底上整体干净。问题：坐石左下沿有一道米色残边，发丝边缘略毛。用 Photoshop“选择并遮住”收一下左下石沿即可，不用重做。 |

仍未交付（P2 的阻塞项）：

- B1 竖屏版（生成器一直出横图，可以先出 1024×1536 竖图，或者横图生成后在构图上留出竖裁空间）
- B2 晨、昏、夜三个时段，横竖屏共 6 张（依赖 B1，B1 已过，可以开始做）
- B3 洞府、宗门、地图、功法 4 个入口物件
- B4 云雾遮罩
- B6 其余 5 个境界的抠图（锻体、练气、筑基、金丹、元婴）。原图就在仓库 `apps/web/public/assets/realm/` 下，见上文 B6 步骤

已接入仓库（未提交）：`apps/web/public/assets/lobby/scene_day.webp`（1920×1280，180KB）、`apps/web/public/assets/realm/cutout/realm_mortal.webp`（1024×1024 RGBA，140KB）。

---

## 第三轮：返工与补交提示词

### R1 · B1 竖版 `scene_day_portrait.webp`（改用“在横版上重构图”）

上一轮在同一对话里接着要竖图，生成器还是出横图。这次**新开一个对话**，上传已通过的 `apps/web/public/assets/lobby/scene_day.webp`，第一句就写死尺寸：

```text
OUTPUT SIZE: 1024 x 1536 pixels, PORTRAIT orientation (taller than wide). This is mandatory. Do NOT output a landscape or square image.

Use the uploaded landscape painting as the style and content reference. Recompose the SAME scene into a tall vertical phone wallpaper, reusing its exact paper color, ink style, linework, pines, mist and the tall flat-topped peak. It must look like it was painted by the same hand on the same paper.

Vertical layout, top to bottom:
1. Top 20%: almost empty warm rice-paper sky with only faint mist (a title bar sits here).
2. Upper middle (20%–50%): the tall slender peak with its small flat empty summit, slightly right of center, with two layers of soft misty mountains behind it.
3. Lower middle (50%–75%): the plain, flat, empty stone terrace, centered horizontally, wide enough for one seated figure. No carvings, no patterns.
4. Bottom 25%: gentle slopes with a few sparse pines on the left and right edges and open empty ground in between.

Sky color stays the same warm paper beige as the reference, NOT blue. Strictly NO architecture, NO waterfalls, NO people, NO animals, NO text, NO Chinese characters, NO seal stamps, NO borders, NO watermarks.
```

还是出横图时的备选：让它先出 1024×1536 的空白宣纸竖幅，再在同一对话里发上面的提示词，并说 “Paint it onto this exact blank portrait canvas”。

验收要点：图片高大于宽；平台中心大约在高度 60% 处、水平居中；山形、纸色和横版放在一起看是同一套画。

### R2 · B6 凡人抠图修边（不用 GPT，手工修）

文件：`apps/web/public/assets/realm/cutout/realm_mortal.webp`（在已接入的版本上修，不要从原图重抠）。

1. Photoshop 打开 → 新建一个 #16181A 纯色图层放在最下面，便于看残边。
2. 选中人物图层 → 选择 → 主体 → 选择并遮住：
   - 用“调整边缘画笔”只涂**坐石左下沿**那道米色边和**发丝外缘**；
   - 平滑 2、羽化 0.5px、移动边缘 -15%；勾选“净化颜色”（数量约 60%）。
3. 输出到“图层蒙版” → 删掉 #16181A 辅助层 → 导出透明 WebP，1024×1024，≤ 150KB，原文件名覆盖。
4. 不要移动、缩放人物，也不要动其他边缘。

验收要点：放在 #16181A 上，坐石左下沿看不到米色线；发丝不发白、不出锯齿。

### R3 · B2 晨 / 暮 / 夜

提示词不变，见上文 “B2 晨 / 暮 / 夜”。注意上传的底图：

- 横版 3 张：上传 `apps/web/public/assets/lobby/scene_day.webp`（已通过）；
- 竖版 3 张：等 R1 通过后，上传竖版成品再做。

每次只上传一张底图、只发一个时段；夜景如果把山形改了，就在提示词开头加一句 `The mountain outlines and terrace must exactly trace the uploaded image.` 再试。

### R4 · 其余仍缺的素材

提示词与步骤不变，按上文对应章节做：

- B3 洞府 / 宗门 / 地图 / 功法：每件一个新对话，必须透明底、1024×1024。
- B4 云雾遮罩：中心必须完全不透明。
- B6 其余 5 个境界：锻体、练气、筑基、金丹、元婴，按上文 B6 步骤用访达或 Photoshop 去背，交付前先按 R2 的方法在深色底上检查一遍边缘。

### 交付建议

下一包按这个顺序交：R1 → R2 → B6 其余 5 张 → B3 → B4 → B2。前三项到齐，我就能先做 P2 的“场景 + 境界人物”部分。

---

## 第三轮验收

| 素材 | 结论 | 说明 |
| --- | --- | --- |
| R1 · B1 竖版 `lobby/scene_day_portrait.webp` | **通过** | 原图 1024×1536，确实是竖图。顶部约 25% 是空白宣纸，平顶高峰在中上偏右，平台水平居中，两侧有松树，底部是坡地。没有建筑、文字和蓝天。放大看笔触清晰；纸色约 #F8E7D4，与横版一致，看得出是同一套画。平台中心约在高度 70% 处，比要求的 60% 低一些，人物位置由前端来对齐，不用返工。已转成 1080×1620 WebP（100KB）接入仓库。 |

还缺：R2 凡人抠图修边、B2 共 6 张（横版 3 张现在就能做，竖版 3 张请上传这张竖版做底图）、B3 共 4 件、B4，以及 B6 其余 5 个境界。

---

## 第四轮：合图提效方案与提示词

### 哪些能合图

| 素材 | 合图？ | 原因 |
| --- | --- | --- |
| B3 四件物件 | **可以，两件一张，共 2 张** | 透明底，互不相干，适合由代码按透明区域切开。第一轮 4 件挤在一张里，每件太小导致发糊；两件一张时每件约 650px，够用。 |
| B2 晨 / 暮 / 夜 | **不行** | 必须在 B1 原图上编辑，并和 B1 逐像素对齐。拼成大图会缩小分辨率，切开后也对不齐。 |
| B4 云雾 | 不需要 | 只有一张。 |
| B6 五境界抠图 | 不用 GPT | 访达可以**批量**去背：一次选中 5 张原图 → 右键 → 快速操作 → 移除背景，一步出 5 张。 |
| R2 凡人修边 | 不用 GPT | 按上文 R2 用 Photoshop 手工修。 |

这样 GPT 一共出 9 张图：B2 6 张、B3 2 张、B4 1 张。

### B3 合图规则（两张都适用，切图依赖这些规则）

- 画布 1536×1024 横版，**完全透明底**。
- 左右各一件，各占自己那一半（768×1024）的中间，四周至少留 60px 透明边。
- 两件之间留出**中间至少 120px 宽、从上到下完全透明的空隙**，两件的任何部分（雾、草、光晕）都不能越过中线。
- 两件比例相同：物件高度约为画布高度的 70%，底部落在同一条水平线上。
- 交付时原图直接给我，我用代码按透明区域切开，再各自补成 1024×1024。

### B3-合图 A：洞府 + 功法书架 `props_sheet_a.png`

```text
Generate ONE single image, 1536x1024 landscape, FULLY TRANSPARENT background. It contains exactly TWO separate objects side by side, like a two-item sprite sheet:

- LEFT half: a small cultivator's cave dwelling carved into a mossy grey rock face. Over the round cave entrance hangs a simple thatched wooden eave supported by two thin wooden posts. A small paper lantern hangs from the eave on the right. Three or four flat stepping stones lead to the entrance. A small crooked pine grows from the top of the rock. The inside of the cave is soft dark shadow. NO crystals, NO gems, NO blue or colored glow, NO magic light.
- RIGHT half: a small open bamboo bookcase with three shelves standing on a flat stone. On the shelves: a few thread-bound books lying flat, rolled bamboo-slip scrolls tied with cord, and on the top shelf one single jade slip with a faint soft jade glow. It must be a bookcase with visible bamboo-pole frame and shelves, NOT a pile of books. NO flowers, NO pots.

Layout rules (mandatory):
- Each object is centered in its own half, about 70% of the image height, with at least 60px of empty transparent margin around it.
- A completely empty, fully transparent vertical gap at least 120px wide runs down the center. Nothing from either object (no mist, grass, glow or shadow) crosses the center line.
- Both objects sit on the same baseline, same scale, same slightly elevated front view, same soft light from the upper left.

Style: modern minimalist Chinese ink-wash (Guofeng) illustration matching the uploaded references; delicate crisp linework, flat-meets-watercolor minimal shading, muted warm greys and bamboo beige, subtle jade green (#2E7D6B), a touch of antique gold (#B58938) on the lantern. Clean, crisp, anti-aliased edges against the transparency, no white fringe.

Strictly NO background, NO ground plane spanning the image, NO people, NO text, NO Chinese characters, NO writing on book spines, NO seal stamps, NO watermarks.
```

### B3-合图 B：山门 + 石案地图 `props_sheet_b.png`

在同一个对话里接着发，保证与合图 A 风格一致：

```text
Now generate ONE more image with exactly the same rules, size, scale, lighting and style as the previous sheet: 1536x1024, FULLY TRANSPARENT background, TWO separate objects side by side with a fully transparent vertical gap at least 120px wide in the center and nothing crossing the center line.

- LEFT half: a distant sect mountain gate seen from far away — a small, elegant three-bay plain stone pailou archway with dark grey tiled roofs on top of a narrow misty mountain peak. A long thin stone stairway winds down from the archway into soft clouds at the bottom; the cloud base fades softly to transparency but stays inside the left half. The archway is small, with slight atmospheric haze. NO red ribbons, NO banners, NO colored decorations, NO carved or written plaque (blank if present), only empty air inside the archway openings.
- RIGHT half: a low, weathered rectangular stone table. On it lies a half-unrolled ancient map scroll showing only abstract ink mountains and winding rivers (absolutely no writing or symbols), one calligraphy brush resting on a small ink stone, and one smooth jade paperweight holding a corner of the map. NO armillary sphere, NO compass, NO globe, NO instruments, NO books, NO flowers. Grounded on a small patch of earth and grass that stays inside the right half.

Same baseline, same slightly elevated front view, same soft light from the upper left, same muted palette with subtle jade green (#2E7D6B) and faint antique gold (#B58938) on the scroll rods. Clean anti-aliased edges, no white fringe.

Strictly NO background, NO people, NO text, NO Chinese characters, NO calligraphy, NO seal stamps, NO watermarks.
```

验收要点：中线一列完全透明（我会用代码检查）；放到深色底上边缘无白边、无锯齿；四件的大小、视角和光源一致。

### B2 / B4

提示词不变，见上文 “B2 晨 / 暮 / 夜” 和 “B4 未解锁云雾”。B2 一张一张做：横版 3 张上传 `apps/web/public/assets/lobby/scene_day.webp`，竖版 3 张上传 `apps/web/public/assets/lobby/scene_day_portrait.webp`。

---

## 第四轮验收：B3 合图

| 素材 | 结论 | 说明 |
| --- | --- | --- |
| B3 合图 A（洞府 + 功法）、合图 B（山门 + 地图） | **通过** | 两张都是真透明底。第一轮的内容问题全部改好：洞府有木檐、灯笼和踏石，没有晶石；山门是素石牌坊立在山顶，没有红绸，匾额空白；石案上只有地图、笔砚和玉镇纸；功法是竹书架。在 #16181A 和 #F5F2EB 上都检查过，边缘无白边、无锯齿。合图 B 的中线空隙只有 54px（要求 120px），但两件没有粘连，切开不受影响。小瑕疵：发光玉简放在第二层而不是顶层，不影响使用。 |

已由代码按透明区域切开：每件保持原像素不缩放，放进 1024×1024 透明画布，水平居中、底边留 60px，四件比例一致。已接入 `apps/web/public/assets/lobby/prop_{cave,gate,map,manual}.webp`（116–187KB）。

---

## 第五轮验收：剩余全部素材

### 结论

| 素材 | 结论 | 说明 |
| --- | --- | --- |
| B2 晨 / 暮 / 夜 · 横版 | **通过** | 和 `scene_day.webp` 做了轮廓叠合，偏移为 0，山形、平台和松树都对得上。晨景是淡桃色天光，暮景是琥珀和朱砂色的地平线，夜景有月牙和星点，平台被月光照亮，不是简单调暗。已转成 1920×1280 接入（122–189KB）。 |
| B2 晨 / 暮 / 夜 · 竖版 | **三张通过，但与白天竖版不对齐** | 这三张彼此完全对齐，但构图和上一轮通过的 `scene_day_portrait.webp` 不同：高峰更低，平台更靠下，顶部留白更多。三张已转成 1080×1620 接入（77–134KB）。**只需重做白天竖版这一张**，让它对齐这三张（见下方 F1）。 |
| B4 云雾 `veil_mist.webp` | **通过** | 真透明底，中心区域不透明度约 99%。盖在洞府物件上，深浅底下都完全看不见下面的物件。已接入（191KB）。 |
| B6 锻体 `realm_body` | **通过** | 与原图逐像素一致，身上的金色气息保留完整。已接入 `realm/cutout/`。 |
| B6 金丹 `realm_jindan` | **通过** | 逐像素一致，腹前内丹光球保留完整。已接入 `realm/cutout/`。 |
| B6 练气 `realm_qi` | **不通过** | 青玉灵气环只剩右半边，左半边被抠掉，看起来像断了一截。 |
| B6 筑基 `realm_foundation` | **不通过** | 莲台被抠掉，只在衣摆下面留了一条绿色残片。 |
| B6 元婴 `realm_yuanying` | **不通过** | 头顶的元婴虚影和两侧的流光全部被抠掉，看不出是元婴境。 |

### 设计决定：人物不带坐石

访达去背把五张图的坐石都去掉了，只有上一轮的凡人图保留了坐石。新的大厅底图本身就有一块平台，人物直接坐在平台上更自然，所以**统一不带坐石**。这样凡人图要按同样方法重抠一次，R2 的石沿残边问题也随之消失。

已接入仓库（未提交）：`lobby/scene_{dawn,dusk,night}.webp`、`lobby/scene_{dawn,dusk,night}_portrait.webp`、`lobby/veil_mist.webp`、`realm/cutout/realm_{body,jindan}.webp`。

另外，访达生成的 5 个 `已移除背景的realm_*.png` 留在了 `apps/web/public/assets/realm/` 目录里，交付后可以删掉。

---

## 第五轮返工

### F1 · 白天竖版重做 `scene_day_portrait.webp`（GPT，1 张）

新开对话，上传 `apps/web/public/assets/lobby/scene_dawn_portrait.webp`：

```text
Edit the uploaded image. Output exactly ONE image, 1024x1536 PORTRAIT (taller than wide), same framing as the upload. Do NOT output a landscape image.

The mountain outlines and terrace must exactly trace the uploaded image. Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty sky at the top and the overall composition stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: Clear calm daytime. Remove the dawn glow completely. The sky is plain, even warm rice-paper beige with no colored band at the horizon, NOT blue. Soft neutral daylight from the upper left; the mist between the peaks is pale and white-grey; pines are muted jade green; the terrace is evenly lit in pale stone grey-beige. Overall bright, airy and low-saturation, the same mood as a quiet midday ink-wash painting.

Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

验收要点：与三张竖版时段图叠合时山形不跳动；地平线没有桃色或橙色。

### F2 · 凡人重抠（访达，1 张）

访达里选中 `apps/web/public/assets/realm/realm_mortal.webp` → 右键 → 快速操作 → 移除背景。如果结果仍然带着坐石，就在 Photoshop 里用套索选中坐石删掉，人物本身不动。

### F3 · 练气 / 筑基 / 元婴补回特效（Photoshop，3 张）

以访达去背的结果为底，从原图把特效补回来：

1. 在 Photoshop 里打开原图（如 `realm/realm_qi.webp`），把访达生成的 `已移除背景的realm_qi.png` 拖进来作为上层。
2. 选中下层原图 → 选择 → 色彩范围 → “取样颜色”，点一下宣纸底色，颜色容差 40 → 确定，再执行 选择 → 反选。现在选中的是“不是宣纸的部分”。
3. 用套索工具按住 Alt，把远山、雾等不要的部分从选区里减掉，只保留特效：
   - **练气**：完整的青玉灵气环（左右两半都要）。
   - **筑基**：整个莲台，包括花瓣和底下的水纹。
   - **元婴**：头顶的元婴小像连同光晕，以及两侧飘带状的流光。
4. 给下层加图层蒙版（只露出特效），再把上层的人物合并下来。
5. 放到 #16181A 深色底上检查：特效保持半透明发光，不带米色方块，人物位置不能移动。
6. 导出透明 WebP，1024×1024，每张 ≤ 150KB，文件名与原图相同。

---

## 第六轮验收

| 素材 | 结论 | 说明 |
| --- | --- | --- |
| F1 白天竖版 `scene_day_portrait.webp` | **通过** | 与三张竖版时段图轮廓叠合，偏移为 0；地平线是素宣纸色，没有桃色。已替换旧版，1080×1620。 |
| F2 凡人 `realm/cutout/realm_mortal.webp` | **通过** | 与原图逐像素一致（平均差 0），坐石已去掉，深色底上边缘干净。已替换带坐石的旧版。 |

P2 素材现状：场景 4 时段 × 横竖 8 张、入口物件 4 件、云雾 1 张、境界抠图 3 张（凡人、锻体、金丹）已齐。仍缺 F3：练气、筑基、元婴补回特效。

# 宗门大比 · 生图提示词素材包（A1–A8）

对应设计稿：[宗门大比设计稿](sect-tournament-design-draft.md) 第 5 节。共 8 项 11 个文件。界面已预留全部位置：素材交付后放到下表路径，再把清单里对应的 `ready` 改为 `true`，界面就会自动换上，无需改代码。

- 场景图清单：`apps/web/src/lib/battle_scenes.json` → `scenes["tournament.chuanguo"]`（A1）
- 其余清单：`apps/web/src/components/tournament/tournamentArt.json`（A2–A8）

未就绪时界面使用现有 CSS 占位，所以可以分批交付。

## 一、统一规格

| 项目 | 要求 |
| --- | --- |
| 禁止 | 文字、汉字、书法、印章字样、Logo、水印、UI 边框；除 A1 外不要人物 |
| 透明底 | A3–A8 导出透明 PNG：主体居中，四周留 8% 边距，边缘干净无白边 |
| 体积 | WebP ≤ 450KB（A1）/ ≤ 300KB（A2）；PNG ≤ 60KB（A3、A5 签筒）/ ≤ 30KB（其余） |
| 昼夜 | 界面有深墨夜间模式。A3–A8 的主体自身要有足够明暗对比，不依赖背景色；A2 只在浅色模式叠加 |
| 放置 | `apps/web/public/assets/tournament/`（A1 例外，放战斗场景目录） |

## 二、画风前缀（按类别选一段，贴在主题描述前面）

**P-场景**（A1；与现有 30 张战斗场景同一前缀，见 [battle-scene-art-prompts.md](battle-scene-art-prompts.md)）

```
Wide 16:10 background plate for a turn-based battle screen, modern minimalist Chinese ink-wash (Guofeng) night scene, deep ink-teal darkness (#16181A to #1F2A2A), soft mist layers, restrained low-saturation palette, subtle starlight, flat-meets-watercolor shading, calm and spacious composition with the horizon and focal elements kept in the central half of the frame, two open flat areas on the left and right thirds for character tokens, the vertical centre line kept quiet and low-contrast, edges gently vignetted, strictly NO people, NO creatures, NO text, NO Chinese characters, NO calligraphy, NO seals, NO UI, NO frames, NO watermark.
```

**P-纸本**（A2；art_spec 2.1 场景模板）

```
modern minimalist Chinese ink-wash (Guofeng) editorial illustration, serene Xianxia cultivation atmosphere, warm rice-paper beige background (#F5F2EB) with generous negative space, subtle muted jade green (#2E7D6B) and antique gold (#B58938) energy accents, crisp delicate linework, flat-meets-watercolor minimal shading, clean composition, strictly NO text, NO Chinese characters, NO calligraphy, NO labels, NO UI borders, NO watermarks.
```

**P-物件**（A3–A8；art_spec 2.2 图标模板）

```
minimalist Chinese Xianxia flat vector emblem icon, refined ink lineart with subtle antique gold (#B58938) and jade (#2E7D6B) accents, centered composition, clean solid background (for transparent PNG extraction), high readability at small mobile sizes, strictly NO text, NO characters, NO shadows, NO clutter, NO watermarks.
```

## 三、逐项提示词

### A1 川国大比会场

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `apps/web/public/assets/battle/scenes/tournament_chuanguo.webp` | 16:10，1920×1200 WebP | 川国大比玩家对局的战斗背景（替换现用的通用演武场） |

> 设计稿原写 2400×1350（16:9）。为与现有战斗场景同规格、同裁切规则，改为 1920×1200。

**主题描述**（接在 P-场景后）

```
Scene: a grand open-air tournament plaza of the Chuan kingdom on a terraced mountain top at night, a wide circular white-jade fighting platform at the center with faint carved concentric rings, six distant sect pavilions arranged in a wide arc on the horizon each marked only by a plain colored banner strip without symbols, rows of empty stone spectator terraces fading into mist, a sea of clouds below, faint antique gold (#D4A853) lantern glow along the platform rim.
```

验收：手机竖屏裁成中间约 45% 宽的竖条后，仍能看到白玉擂台；左右三分之一处平坦，可放头像；中线附近没有高对比物体。

### A2 对阵长卷底纹

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `tournament/bracket_scroll.webp` | 3:1，3000×1000 WebP | 桌面对阵图底图（仅浅色模式，约 35% 不透明度叠加） |

**主题描述**（放在 P-纸本前）

```
An extremely long horizontal rice-paper handscroll texture, very faint ink-wash mountain ridges only along the top and bottom edges, a soft circular cloud motif barely visible at the exact center, the entire middle band left empty and clean for overlaid content, subtle paper fiber,
```

验收：中部 70% 高度内几乎纯色，叠上 64 个签位后仍清晰可读。

### A3 冠军玉台

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `tournament/champion_dais.png` | 1:1，1024×1024 透明 PNG | 对阵图中央冠军位、颁奖页冠军像的底座 |

**主题描述**（放在 P-物件前）

```
A round white-jade pedestal seen from a slight front three-quarter view, a small antique gold ding cauldron motif carved on its front face, faint jade-green qi wisps rising from its top surface, the top surface flat and empty so a portrait can sit on it, isolated object,
```

验收：顶面空出来，用于叠放头像（界面把头像压在玉台上方约 40% 高度处）。

### A4 名次玉牌（金、银、铜各一）

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `tournament/token_gold.png` | 1:1，512×512 透明 PNG | 颁奖台第 1 名、上届前三 |
| `tournament/token_silver.png` | 同上 | 第 2 名 |
| `tournament/token_bronze.png` | 同上 | 第 3 名 |

**主题描述**（三张分别生成，只换颜色那一句，放在 P-物件前）

```
A single rounded jade token hanging from a short silk cord, carved cloud border pattern around an empty smooth center, [antique gold jade / pale silver-white jade / warm bronze-brown jade], front view, isolated object,
```

验收：中央留空（界面会在中央叠「魁、亚、季」字），三张轮廓完全一致、只有颜色不同。显示尺寸只有 22–40px，轮廓要粗、简洁。

### A5 竹签与签筒

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `tournament/lot_stick.png` | 1:6，128×768 透明 PNG | 抽签动画里飞出的竹签（会被 CSS 复制 12 根） |
| `tournament/lot_pot.png` | 1:1，512×512 透明 PNG | 抽签动画的签筒 |

**主题描述**（两张分别生成，放在 P-物件前）

```
A single slender bamboo lottery stick, vertical, warm natural bamboo color with ink lineart, a small blank cinnabar-red tip at the top end, isolated object,
```

```
A cylindrical bamboo lot container with two bound rattan rings, slightly open top, warm natural bamboo color with ink lineart, front view, isolated object,
```

验收：签筒内部开口朝上、留出空间（动画里竹签从筒口飞出）。

### A6 空白朱砂印

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `tournament/seal_blank.png` | 1:1，512×512 透明 PNG | 「晋」「止」印的印底（印文由 CSS 渲染） |

**主题描述**（放在 P-物件前，并把 P-物件中的 "jade accents" 替换为 "cinnabar red (#B83B32)"）

```
A blank square cinnabar seal impression stamped on paper, rough uneven mottled edges, slight ink grain texture, completely empty inside with no strokes at all, front view,
```

验收：印面内部完全空白、均匀。界面会用滤镜把它染成灰色作为「止」印，所以要用纯朱砂一色，不要叠其他颜色。

### A7 墨痕交锋笔触

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `tournament/ink_clash.png` | 3:1，1200×400 透明 PNG | 登台对峙画面中间的交锋笔触 |

**主题描述**（放在 P-物件前）

```
Two dynamic ink brush strokes crossing into an X-shaped clash, ink splashes at the intersection, one stroke tinted jade green, the other tinted cinnabar red, dry-brush texture at the stroke ends, isolated on plain background,
```

验收：交叉点在正中央；左半边青玉、右半边朱砂（左侧是玩家）。

### A8 战鼓图标

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `tournament/war_drum.png` | 1:1，128×128 透明 PNG | 「击鼓报名」按钮图标、执法堂大比页签 |

**主题描述**（放在 P-物件前）

```
A small Chinese war drum on a short wooden stand with two crossed drumsticks resting on top, bold simple silhouette,
```

验收：缩到 18px 仍能认出是鼓。

## 四、交付清单

| 编号 | 文件 | 清单键 | ready |
| --- | --- | --- | --- |
| A1 | `battle/scenes/tournament_chuanguo.webp` | `battle_scenes.json › tournament.chuanguo` | true |
| A2 | `tournament/bracket_scroll.webp` | `tournamentArt.json › bracketScroll` | true |
| A3 | `tournament/champion_dais.png` | `championDais` | true |
| A4 | `tournament/token_gold.png` / `token_silver.png` / `token_bronze.png` | `tokenGold` / `tokenSilver` / `tokenBronze` | true |
| A5 | `tournament/lot_stick.png` / `lot_pot.png` | `lotStick` / `lotPot` | true |
| A6 | `tournament/seal_blank.png` | `sealBlank` | true |
| A7 | `tournament/ink_clash.png` | `inkClash` | true |
| A8 | `tournament/war_drum.png` | `warDrum` | true |

2026-12-06：11 个素材文件已交付并通过独立素材审核。生成提示词见 [生成记录](sect-tournament-art-generation.json)，尺寸与体积检查及页面接入结论见 [交付验收记录](sect-tournament-art-delivery.json)。素材文件验收与页面接入视觉验收分别记录。

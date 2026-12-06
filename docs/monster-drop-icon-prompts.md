# 妖兽掉落 · 物品图标生图提示词（I1–I12）

对应设计稿：[妖兽掉落设计稿](monster-drop-design-draft.md)。共 12 组 48 枚图标，覆盖 D1 新增的全部物品：五类妖兽材料、破境丹、入门法器，每类各分一至四品。

界面已预留全部位置：每件物品都有独立的图标路径 `apps/web/public/assets/icons/items/<物品ID>.png`，目前放的是旧的通用占位图。素材交付后**直接覆盖同名文件**即可，不用改代码或配置。可以分批交付，没覆盖的文件继续显示占位图。

## 一、统一规格

| 项目 | 要求 |
| --- | --- |
| 尺寸 | 128×128 透明底 PNG（RGBA），主体居中，四周留 10% 边距 |
| 体积 | 单枚 ≤ 30KB（单测会检查） |
| 禁止 | 文字、汉字、数字、印章字样、Logo、水印、边框、投影 |
| 品级 | 界面会给图标外框按品级着色，**图标本身不要用品级色区分**。品级靠材质、细节和灵光强弱递进：一品朴素、二品微光、三品金纹、四品星辉 |
| 昼夜 | 界面有浅色纸本和深墨夜间两种底色。主体要有清晰的深色描边和足够亮部，不能依赖背景色才看得清 |
| 小尺寸 | 结算单里显示 26px，纳戒列表显示 40px。缩到 26px 时轮廓仍能一眼认出 |

**出图方式建议**：每组用一条提示词出一张横排四联图（4 个品级从左到右），再切成 4 枚。同一张图里画风、光源和线条粗细天然一致，比逐张生成稳定。

## 二、画风前缀（art_spec 2.2 图标模板，贴在每组主题前面）

```
minimalist Chinese Xianxia flat vector emblem icon set, refined ink lineart with subtle antique gold (#B58938) and jade (#2E7D6B) accents, four variants of the same object arranged in a single horizontal row with equal spacing, identical scale, identical camera angle and identical lighting for all four, each variant centered in its own square cell, progressing from plain on the left to most precious on the right, clean solid flat background (for transparent PNG extraction), high readability at small mobile sizes, strictly NO text, NO characters, NO numbers, NO shadows, NO frames, NO clutter, NO watermarks.
```

**品级递进**（各组通用，写在主题描述末尾）

```
Variant 1 (left): plain natural material, matte, no glow. Variant 2: faint jade (#2E7D6B) inner glow and finer detail. Variant 3: thin antique gold (#B58938) veins or trims and a soft halo. Variant 4 (right): richest form with tiny star-like sparkles and a calm luminous aura, still restrained.
```

## 三、逐组提示词

### I1 灵草（炼丹主料）

| 文件（左→右） | 物品 |
| --- | --- |
| `lingcao_1.png` `lingcao_2.png` `lingcao_3.png` `lingcao_4.png` | 一品灵草 … 四品灵草 |

```
Subject: a single sprig of spirit herb with three slender leaves and a small root clump, leaves become more numerous and translucent from left to right, the rightmost has a tiny glowing bud at the tip.
```

### I2 精魄（炼丹辅料）

| 文件（左→右） | 物品 |
| --- | --- |
| `jingpo_1.png` … `jingpo_4.png` | 一品精魄 … 四品精魄 |

```
Subject: a small floating teardrop-shaped wisp of condensed beast spirit essence, semi-transparent mist inside a soft crystal skin, swirling faint core, the core becomes brighter and more defined from left to right.
```

### I3 妖骨（炼器主料）

| 文件（左→右） | 物品 |
| --- | --- |
| `yaogu_1.png` … `yaogu_4.png` | 一品妖骨 … 四品妖骨 |

```
Subject: a single short curved beast bone fragment lying diagonally, ivory colored with ink outline, from left to right the bone becomes denser and polished, with engraved-looking natural grain lines.
```

### I4 妖丹（炼器辅料）

| 文件（左→右） | 物品 |
| --- | --- |
| `yaodan_1.png` … `yaodan_4.png` | 一品妖丹 … 四品妖丹 |

```
Subject: a round beast core pearl, slightly irregular sphere with a cloudy interior and a faint vertical slit-like light inside like a beast eye, from left to right it becomes smoother, deeper in tone and more luminous. Must read clearly different from the pill bottle icon.
```

### I5 妖兽肉（灵兽食材）

| 文件（左→右） | 物品 |
| --- | --- |
| `yaorou_1.png` … `yaorou_4.png` | 一品妖兽肉 … 四品妖兽肉 |

```
Subject: a stylized cut of beast meat on a short bone, simple marbled slab drawn in flat muted crimson and cream tones, appetizing but not gory, NO blood, from left to right the marbling becomes finer and a faint spirit mist rises from it.
```

### I6 破境丹（渡劫丹药）

| 文件（左→右） | 物品 |
| --- | --- |
| `pojing_pill_1.png` … `pojing_pill_4.png` | 一品破境丹 … 四品破境丹 |

```
Subject: a single round elixir pill resting on a tiny lotus-petal tray, a thin spiral thunder-cloud pattern faintly visible on the pill surface hinting at breaking through a barrier, from left to right the pill surface becomes more lustrous and the spiral pattern brighter. Must read clearly different from the beast core pearl (I4) and from the generic pill bottle.
```

### I7–I12 入门法器（四个系列 × 六个部位）

四个系列对应一至四品，同一部位的四件放在一张四联图里：

| 品级 | 系列 | 材质意象（写进每组主题） |
| --- | --- | --- |
| 一品 | 青竹 | green bamboo and hemp cord, simple and light |
| 二品 | 赤铜 | warm red bronze with hammered texture |
| 三品 | 玄金 | dark blackened gold with fine antique gold inlay |
| 四品 | 星陨 | meteoric dark iron with tiny embedded starlight specks |

在品级递进段前加一句：

```
Left to right the four variants are made of: green bamboo and hemp cord; warm red bronze with hammered texture; dark blackened gold with fine antique gold inlay; meteoric dark iron with tiny embedded starlight specks.
```

| 组 | 文件（左→右） | 物品 | 主题描述 |
| --- | --- | --- | --- |
| I7 剑 | `starter_1_weapon.png` … `starter_4_weapon.png` | 青竹剑、赤铜剑、玄金剑、星陨剑 | `Subject: a straight Chinese jian sword shown diagonally from lower left to upper right, simple guard and short tassel.` |
| I8 甲 | `starter_1_armor.png` … `starter_4_armor.png` | 青竹甲、赤铜甲、玄金甲、星陨甲 | `Subject: a front view of a sleeveless lamellar chest armor vest with shoulder straps.` |
| I9 冠 | `starter_1_helm.png` … `starter_4_helm.png` | 青竹冠、赤铜冠、玄金冠、星陨冠 | `Subject: a small Daoist topknot crown (guan) with a single hairpin through it, three-quarter view.` |
| I10 戒 | `starter_1_ring.png` … `starter_4_ring.png` | 青竹戒、赤铜戒、玄金戒、星陨戒 | `Subject: a single finger ring with a small round setting, three-quarter view.` |
| I11 靴 | `starter_1_boots.png` … `starter_4_boots.png` | 青竹靴、赤铜靴、玄金靴、星陨靴 | `Subject: a pair of ankle-high cloud-toe cultivator boots, side view, slightly overlapping.` |
| I12 佩 | `starter_1_necklace.png` … `starter_4_necklace.png` | 青竹佩、赤铜佩、玄金佩、星陨佩 | `Subject: a round waist pendant (pei) hanging from a short cord with a small knot and tassel.` |

## 四、交付与验收

1. 每张四联图切成 4 枚 128×128 透明 PNG，按上表文件名覆盖 `apps/web/public/assets/icons/items/` 下的同名文件。
2. 压缩到 ≤ 30KB（如 `pngquant --quality 70-90`），保留透明通道。
3. 运行 `pnpm --filter @xianxia/web test -- itemIcons`：检查 48 个文件都在、都是 RGBA PNG、都不超过 30KB。
4. 看三处效果：纳戒列表（40px）、物品详情、一键历练结算单（26px）。分别在日间和夜间、375px 和 1280px 下检查轮廓是否清楚、四个品级能否区分。
5. 验收红线：不能出现任何文字或乱码；I4 妖丹、I6 破境丹和现有丹药瓶三者一眼能分开。

2026-12-06：I1–I12 共 48 枚专属图标已按同名路径交付。最终提示词见 [生成记录](monster-drop-icon-generation.json)，规格、测试及双端昼夜页面验收见 [交付记录](monster-drop-icon-delivery.json)，预览与截图见 `docs/monster-drop-icon-evidence/`。物品详情已优先使用本批专属图标，保留现有布局。

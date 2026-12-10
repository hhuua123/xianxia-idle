# 天机系统 V1 · 美术素材提示词

系统界面已用内置矢量纹样（星盘、回纹、云纹角、字符徽记、渐变灵珠）完整可玩，素材到位后逐张替换即可。

**接入方式**：把文件放进 `apps/web/public/assets/system/`，再到 `apps/web/src/lib/systemPresentation.ts` 的 `SYSTEM_ART` 把对应键从 `null` 改成文件名（如 `sprite: 'sprite_idle.webp'`）。没登记的键继续用内置纹样，不会请求缺失文件。

## 一、统一规格

| 项目 | 要求 |
| --- | --- |
| 风格定位 | 系统是宿主身上的「外挂天机」：**夜色星盘 + 鎏金描线 + 玉青灵光**。仍是国风修仙语汇（回纹、云纹、星宿图、铜钱、印章），区别于宣纸大厅，但不要赛博、霓虹、科幻 HUD |
| 主色 | 深靛底 `#0D1222`–`#1C2541`，鎏金 `#E7C57C` / 暗金 `#B9893A`，玉青 `#82D8C6`，朱砂点缀 `#E0705F` |
| 品阶色 | 白阶 `#DDD8C8`、绿阶 `#7BCC84`、蓝阶 `#74AFEF`（与游戏品级色一致，不要换） |
| 格式 | 透明底 PNG 导出为 `.webp`（质量 85）；图标类单张 ≤ 60KB，背景 ≤ 450KB |
| 禁止 | 文字、汉字、书法、数字、水印、Logo；图标不要投影和杂物 |

### 图标统一前缀

```text
Minimalist Chinese Xianxia emblem icon, refined antique gold (#E7C57C) filigree lineart on a transparent background, subtle jade (#82D8C6) inner glow, flat-meets-engraved metal shading, centered, readable at 48px on a deep indigo (#141B31) UI, strictly NO text, NO Chinese characters, NO numbers, NO drop shadow, NO background plate, NO watermark.
```

### 场景 / 纹样统一前缀

```text
Modern minimalist Chinese ink-and-gold (Guofeng) night celestial style, deep indigo night sky (#0D1222 to #1C2541), fine antique gold (#E7C57C) engraved linework, faint jade (#82D8C6) starlight, ancient Chinese star-chart and armillary motifs, restrained low-saturation palette, elegant and calm, strictly NO text, NO Chinese characters, NO calligraphy, NO seals with writing, NO people, NO UI buttons, NO watermark.
```

---

## 二、系统小精灵（最重要，先做这组）

大厅里绕着打坐宿主飞的小家伙，点击进入系统。显示尺寸手机约 60px、桌面约 96px，要在宣纸浅色大厅和深靛系统页两种底上都清楚。

| 键 | 文件名 | 尺寸 | 提示词（英文） |
| --- | --- | --- | --- |
| `sprite` | `sprite_idle.webp` | 512×512 透明 | A tiny chibi celestial spirit mascot, round glowing pearl-white body like a soft dumpling of starlight, two small translucent jade-gold butterfly-cloud wings, big gentle dark eyes, a tiny golden star floating above its head like a crown, a wisp of cloud tail, cute and friendly, Chinese Xianxia fairy-spirit style, soft cel shading with warm golden rim light, full body centered, transparent background, strictly NO text, NO watermark. |
| `spriteTalk` | `sprite_talk.webp` | 512×512 透明 | Same tiny chibi celestial spirit mascot as before (identical design, colors, proportions), now mouth open in a cheerful talking expression, one tiny wing raised as if waving, small sparkles around the head, transparent background, strictly NO text, NO watermark. |

> 先出 `sprite`，满意后把它作为参考图再出 `spriteTalk`，保证是同一只。

---

## 三、界面纹样与背景

| 键 | 文件名 | 尺寸 | 提示词（场景前缀 + 下列描述） |
| --- | --- | --- | --- |
| `backdrop` | `backdrop.webp` | 1920×1200 | Full-page background: a vast deep indigo night sky with a huge faint golden ancient Chinese star chart (concentric rings, 28 lunar mansions constellation lines, armillary sphere arcs) offset to the upper right, soft nebula haze in muted teal near the bottom, very low contrast so UI panels stay readable, center area kept dark and quiet. |
| `panelFrame` | `panel_frame.webp` | 384×384 透明 | A square ornamental UI frame for a 9-slice border: thin double antique gold line border, small cloud-scroll (xiangyun) ornaments on all four corners, tiny Greek-key (huiwen) fret details mid-edge, the center fully transparent, corners exactly 48px, edges seamless and tileable. |
| `cornerOrnament` | `corner_cloud.webp` | 128×128 透明 | A single top-left corner ornament: an antique gold auspicious cloud (xiangyun) curl joined to an L-shaped double line, fine filigree, transparent background, the corner point at the exact top-left of the canvas. |
| `cardBack` | `card_back.webp` | 600×800 透明 | A tarot-like card back for a gacha draw: deep indigo field, a centered golden armillary sphere and star chart medallion, thin gold double border with cloud corners, faint jade star dots, symmetrical. |
| `fragment` | `fragment.webp` | 256×256 透明 | A single faceted crystal shard (subsystem fragment), pentagonal gem shape, pearl-white core with neutral glow so the UI can tint it, fine gold engraved edge, transparent background. |

---

## 四、活跃宝箱、货币与道具（图标前缀 + 描述）

| 键 | 文件名 | 尺寸 | 描述 |
| --- | --- | --- | --- |
| `chestClosed` | `chest_closed.webp` | 256×256 | A small closed treasure chest of dark lacquered wood with gold cloud-pattern bands and a round jade lock, faint golden light leaking from the seam. |
| `chestOpen` | `chest_open.webp` | 256×256 | The same treasure chest opened and empty, lid tilted back, soft fading glow inside. |
| `currencyGold` | `point_gold.webp` | 128×128 | A round golden system-point coin, ancient Chinese square-holed coin silhouette with a star-chart engraving, warm gold glow. |
| `currencyCyan` | `point_cyan.webp` | 128×128 | Same coin design, made of luminous cyan jade. |
| `currencyRed` | `point_red.webp` | 128×128 | Same coin design, made of deep vermilion red crystal. |
| `systemExp` | `system_exp.webp` | 128×128 | A glowing jade-green spirit orb with a small swirling star inside, representing system experience. |
| `taskPoint` | `task_point.webp` | 128×128 | A small vermilion-and-gold round seal token with a plum blossom motif (no writing), representing task points. |
| `claimCard` | `claim_card.webp` | 128×128 | A slim violet jade tablet card with a gold border and a tiny star, representing an extra-claim voucher. |
| `bloodChest` | `blood_chest.webp` | 128×128 | A small crimson lacquer box with gold claw-mark ornaments and a drop-shaped ruby on the lid (beast blood essence chest). |
| `artifactChest` | `artifact_chest.webp` | 128×128 | A small azure lacquer box with gold flame-and-sword ornaments and a sapphire on the lid (artifact material chest). |

---

## 五、抽奖档位印（7 枚，图标前缀 + 描述）

金属铜钱印，圆形，正中留空（界面不再叠字）。尺寸 256×256。

| 键 | 文件名 | 描述 |
| --- | --- | --- |
| `poolBronze` | `pool_bronze.webp` | A round bronze medallion with a cloud-ring rim and a star-chart center, warm bronze patina. |
| `poolIron` | `pool_iron.webp` | Same medallion design in dark red iron (chitie), rugged forged texture. |
| `poolSilver` | `pool_silver.webp` | Same medallion design in polished silver, cool white highlights. |
| `poolGold` | `pool_gold.webp` | Same medallion design in bright gold with a faint cyan jade inlay ring. |
| `poolAmethyst` | `pool_amethyst.webp` | Same medallion design carved from violet amethyst crystal with gold rim. |
| `poolPlatinum` | `pool_platinum.webp` | Same medallion design in pale platinum with icy teal glow. |
| `poolDiamond` | `pool_diamond.webp` | Same medallion design of clear faceted diamond with a vermilion inner glow. |

> 先出青铜，以它为参考图出其余 6 枚，保证同一造型。

---

## 六、子系统徽记（17 枚，图标前缀 + 描述）

尺寸 256×256，圆内主体，外圈由界面绘制（不要自带圆框）。界面会按品阶加白 / 绿 / 蓝光晕，素材本身以金线 + 玉青为主。

| 键 | 文件名 | 描述 |
| --- | --- | --- |
| `emblem_cave_farm` | `emblem_cave_farm.webp` | Terraced spirit rice paddies with a single glowing grain ear. |
| `emblem_cave_forest` | `emblem_cave_forest.webp` | A stylised ancient spirit tree with layered canopy. |
| `emblem_cave_garden` | `emblem_cave_garden.webp` | A herb garden plot with a blooming lingzhi mushroom and a ginseng leaf. |
| `emblem_cave_mine` | `emblem_cave_mine.webp` | A crystal cluster emerging from a rock seam with a small pickaxe. |
| `emblem_qi_aid` | `emblem_qi_aid.webp` | A swirling vortex of spiritual qi gathering into a gourd. |
| `emblem_enhance_aid` | `emblem_enhance_aid.webp` | A whetstone with a sword edge and rising sparks. |
| `emblem_pet_blood` | `emblem_pet_blood.webp` | A drop of glowing beast blood with a faint beast claw silhouette. |
| `emblem_artifact_aid` | `emblem_artifact_aid.webp` | A small alchemical flame hovering over a refined metal ingot. |
| `emblem_sect_aid` | `emblem_sect_aid.webp` | A sect gate archway with a token plaque (no writing). |
| `emblem_atk` | `emblem_atk.webp` | A crossed sword and spear with a sharp light flare. |
| `emblem_hp` | `emblem_hp.webp` | A glowing heart-shaped jade pendant with vitality aura. |
| `emblem_pdef` | `emblem_pdef.webp` | A bronze tortoise-shell shield. |
| `emblem_mdef` | `emblem_mdef.webp` | A taiji-like spiritual barrier orb with talisman ribbons (no writing). |
| `emblem_tribulation` | `emblem_tribulation.webp` | A lightning bolt striking a lotus that stays unharmed. |
| `emblem_alchemy` | `emblem_alchemy.webp` | A three-legged alchemy cauldron with rising cloud of pill smoke. |
| `emblem_tasks` | `emblem_tasks.webp` | An unrolled scroll with check marks drawn as tiny stars (no writing). |
| `emblem_shop` | `emblem_shop.webp` | A small pavilion stall with a hanging lantern and a fate jade orb. |

---

## 七、交付清单

共 **41** 张：小精灵 2、纹样背景 5、宝箱货币道具 10、档位印 7、徽记 17。全部放入 `apps/web/public/assets/system/` 后改 `SYSTEM_ART` 登记即可，无需改动样式。

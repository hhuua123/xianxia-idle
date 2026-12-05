# 星罗阵场景背景 · 21 张重画提示词

第一批验收时，下面这 21 张是从总览拼图里切出来再放大的，画面发糊，需要**逐张单独重画**。

已经通过、接进游戏的 9 张不在本文档里，不用重画：演武场、青石林、白羽山、翠微寒潭、紫霄古栈、幽篁剑冢、赤焰丹谷、魔音荒谷、问鼎碑。

## 一、规格（与第一批相同）

| 项目 | 要求 |
| --- | --- |
| 尺寸 | 1920×1200（16:10），`.webp`，质量约 82，单张 ≤ 450KB |
| 原生分辨率 | **生图原始输出长边 ≥ 1536px**。不允许从拼图、目录图或缩略图裁切后放大 |
| 构图 | 地平线和主体放在画面中央 1/2；左右三分之一各留一片平坦地面放头像；**中线附近不要放发亮或高对比的物体** |
| 色调 | 深墨玄青夜色（`#16181A`–`#1F2A2A`），低饱和，亮部 ≤ 画面 15% |
| 禁止 | 人物、怪物、文字、汉字、书法、印章、UI 边框、水印 |

## 二、上一批的问题，这次要避开

1. **一次只生成一张图。** 如果工具生成了拼图、多宫格或目录海报，直接作废重来。
2. **中线保持安静。** 闪电、水晶、浑天仪、发光祭坛等亮的东西放到左右远景或画面上方边缘，不要压在中线上。
3. **论剑台 6 派要明显不同。** 上一批 6 张都是同一套「楼阁加广场」的模板。这次各派的地貌和材质要一眼能分清：云海、采石峡谷、灵谷、山顶方台、观星台、月下湖面。
4. **商盟 4 阁是室内**，但地面同样要平坦开阔，两侧留出站位。

## 三、统一前缀（每条都先贴这一段）

```
Wide 16:10 background plate for a turn-based battle screen, modern minimalist Chinese ink-wash (Guofeng) night scene, deep ink-teal darkness (#16181A to #1F2A2A), soft mist layers, restrained low-saturation palette, subtle starlight, flat-meets-watercolor shading, calm and spacious composition with the horizon and focal elements kept in the central half of the frame, two open flat ground areas on the left and right thirds for character tokens, the vertical centre line kept quiet, dark and low-contrast with no bright objects on it, edges gently vignetted, strictly NO people, NO creatures, NO text, NO Chinese characters, NO calligraphy, NO seals, NO UI, NO frames, NO watermark.
```

## 四、统一后缀（每条最后都加这一句）

```
Single standalone illustration only, one scene filling the whole canvas, NOT a grid, NOT a collage, NOT a contact sheet, NOT a catalog page, high native resolution with fine detail.
```

## 五、逐张场景描述（接在前缀之后、后缀之前）

### 秘境历练（4 张）

| 文件名 | 场景 | 场景描述（英文） |
| --- | --- | --- |
| `map_chenxingguze.webp` | 沉星古泽 | Scene: a vast ancient marsh at night, shallow dark mirror-like water with constellations reflected, a few fallen star fragments glowing faintly beneath the water near the left and right edges only, reeds and leaning dead trees framing both sides, low mist over the water, deep indigo with soft starlight-gold accents. |
| `map_xuanmingshuangya.webp` | 玄冥霜崖 | Scene: a frozen black cliff plateau, flat frost-covered rock shelves in the foreground, icicle-hung cliff walls rising at the far left and right, a distant blizzard veil on the horizon, faint aurora haze high in the sky near the top edge, icy blue-white accents kept dim. |
| `map_tianqueyixu.webp` | 天阙遗墟 | Scene: ruins of a celestial palace floating above a sea of clouds, a broad cracked white-jade terrace in the foreground, toppled pillars and broken stair fragments at both sides, a distant cracked gate arch small and dim on the horizon slightly off-centre, faint antique gold (#D4A853) glow from the ruins, overall still dark and night-toned. |
| `map_jieyuan.webp` | 界渊古阵 | Scene: the edge of a world-rift, an enormous ancient circular formation carved into dark bedrock seen in low perspective, its rune grooves glowing very faintly, a torn starry void opening high in the upper sky near the top edge, no lightning on the centre line, cold violet-teal accents. |

### 宗门禁地（6 张，一重比一重凶险）

| 文件名 | 场景 | 场景描述（英文） |
| --- | --- | --- |
| `forbidden_1.webp` | 第 1 重 · 守炉铜人 | Scene: an underground forge hall in a sect's forbidden grounds, a giant cold bronze furnace far back on the horizon with only a dim ember glow, heavy bronze chains hanging from the ceiling at both sides, scorched flat stone floor, dull bronze accents. |
| `forbidden_2.webp` | 第 2 重 · 玄木长老影 | Scene: a sealed ancient woodland hall, enormous dark tree roots grown through stone walls at both sides, hanging plain talisman cords without any writing, faint green spirit motes drifting near the edges, flat mossy stone floor, dark wood-green accents. |
| `forbidden_3.webp` | 第 3 重 · 霜衣守关人 | Scene: a frost-sealed corridor hall, frozen waterfalls along the left and right walls, a small empty ice throne far back and dim, snow drifting through a broken roof, flat icy floor with faint reflections, pale cyan accents kept subdued. |
| `forbidden_4.webp` | 第 4 重 · 赤霄剑影 | Scene: a crimson-lit sword pavilion, a ring of floating sword silhouettes high above near the top edge of the frame, scorched dark lacquered floor, red glow (#D6554B) kept dim and concentrated near the edges, the centre of the floor dark and calm. |
| `forbidden_5.webp` | 第 5 重 · 镇岳古傀 | Scene: a colossal mountain-carved hall, giant dormant stone puppet statues standing against the far left and right walls, heavy square pillars, thin shafts of moonlight falling to the sides rather than the centre, flat dusty stone floor, earthen ochre accents. |
| `forbidden_6.webp` | 第 6 重 · 界域镇守 | Scene: the deepest forbidden chamber, a vast circular sealing platform in the foreground floating over a dark void, broken chains drifting at both sides, a cracked starry dome overhead, faint solemn gold seams in the floor, deep violet tones, no lightning and no bright beam on the centre line. |

### 论剑台（6 派投影，每派的地貌要明显不同）

| 文件名 | 宗门 | 场景描述（英文） |
| --- | --- | --- |
| `sword_arena_qingyun.webp` | 青云剑宗 | Scene: an open white-stone dueling platform floating above a vast sea of clouds, no buildings, distant floating peaks at the far left and right, thin sword-shaped cloud streaks in the sky, clean jade-green and moonlight-white accents, airy and clear mood. |
| `sword_arena_badao.webp` | 霸刀门 | Scene: a rough black iron dueling floor in the bottom of a rugged quarry canyon, steep cut-rock walls on both sides with giant broken saber blades planted into them, drifting sparks near the edges, dark iron-grey and dim forge-orange accents, heavy and forceful mood, no palace buildings. |
| `sword_arena_yuling.webp` | 御灵谷 | Scene: a mossy circular natural clearing in a misty spirit valley, huge ancient trees and softly glowing spirit flowers framing the left and right, fireflies near the edges, no stone palace, soft verdant green accents, harmonious mood. |
| `sword_arena_zhenyue.webp` | 镇岳宗 | Scene: a massive square stone platform carved directly into a bare mountain summit, thick raw rock walls and boulders at both sides, heavy clouds pressing low over distant ridges, earthen brown and stone-grey accents, immovable and steady mood, no ornate buildings. |
| `sword_arena_xingluo.webp` | 星罗阁 | Scene: an observatory terrace under a vivid star-filled sky, a large bronze armillary sphere placed at the far right edge rather than the centre, faint star-chart line inlays on the floor without any text, clear constellations above, starlight-blue and pale gold accents. |
| `sword_arena_yingyue.webp` | 影月派 | Scene: a silent dark wooden dueling platform on a still black lake, a huge pale moon low at the upper left, long soft shadows, drifting veils of mist, dark willow silhouettes at both edges, silver moonlight and deep blue-black accents, stealthy mood. |

### 万宝商盟（4 阁，傀儡试炼，室内）

| 文件名 | 场景 | 场景描述（英文） |
| --- | --- | --- |
| `commerce_foundation.webp` | 筑基阁 · 木甲人 | Scene: a merchant guild's wooden puppet-testing hall interior, polished timber floor wide and empty in the foreground, racks of wooden gears and carved limbs along the left and right walls, warm dim lanterns near the edges, wood-brown accents. |
| `commerce_jindan.webp` | 金丹阁 · 铁甲人 | Scene: an iron-clad trial chamber interior inside a merchant tower, riveted iron walls, hanging counterweights and pulleys at both sides, flat dark iron floor, cold steel-grey light with faint gold trim. |
| `commerce_yuanying.webp` | 元婴阁 · 铜甲人 | Scene: an opulent bronze trial vault interior, bronze wall panels with abstract cloud patterns (no characters), stacked treasure chests at the far left and right, warm bronze and gold accents kept dim, no large glowing crystal and nothing bright in the centre. |
| `commerce_sealed.webp` | 云雾封印 · 银甲人 | Scene: a sealed silver hall interior veiled in swirling clouds, silver lattice screens on both sides, faint floating sealing rings of light high near the ceiling edges, flat pale stone floor, cool silver-white and pale cyan accents, mysterious mood. |

### 通用兜底

| 文件名 | 场景 | 场景描述（英文） |
| --- | --- | --- |
| `generic.webp` | 斗法 | Scene: an open wilderness plateau at night, low rolling hills, sparse grass and scattered stones, a wide starry sky with a faint milky way, neutral ink-teal palette with a hint of jade, suitable for any battle. |

## 六、交付与接入

1. 文件名严格按上表，放进 `apps/web/public/assets/battle/scenes/`。同名文件直接覆盖，可以分批交付。
2. 每交付一张，就把 `apps/web/src/lib/battle_scenes.json` 里对应场景的 `ready` 改成 `true`。
3. 交付时请附上每张图的生图原始尺寸，用来确认不是放大图。
4. 在 `http://localhost:5190/?battlePreview=1&ally=6&enemy=6&scene=<场景 id>` 预览，手机竖屏 375px 和桌面 1280px 各看一次。场景 id 示例：`forbidden.4`、`swordArena.badao`、`commerce.yuanying`。

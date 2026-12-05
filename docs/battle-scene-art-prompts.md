# 星罗阵战斗场景背景 · 生图提示词素材包

本素材包为每个战斗场景单独提供一张背景图。共 30 张，文件名与 `apps/web/src/lib/battle_scenes.json` 一一对应。

## 一、统一规格

| 项目 | 要求 |
| --- | --- |
| 尺寸 | 16:10，1920×1200，导出 `.webp`（质量约 82，单张 ≤ 450KB） |
| 构图 | 手机竖屏会裁成「居中竖条」（约画面中间 45% 宽），主体与地平线放在画面**中央 1/2 区域**，四角允许虚化；画面左右两侧各留一块可放 1–6 个头像的平坦区域，**中线附近不要放高对比物体**（那里是双方交锋与招式名的位置） |
| 色调 | 夜色深墨玄青为底（接近 `#16181A`–`#1F2A2A`），整体偏暗、低饱和，亮部 ≤ 画面 15%；点缀色只用场景本身的主题色（每张见下表） |
| 禁止 | 不要文字、汉字、书法、印章、人物、怪物、UI 边框、水印、Logo |
| 放置 | 生成后放入 `apps/web/public/assets/battle/scenes/`，文件名严格按下表 |

## 二、统一画风前缀（每条都先贴这一段）

```
Wide 16:10 background plate for a turn-based battle screen, modern minimalist Chinese ink-wash (Guofeng) night scene, deep ink-teal darkness (#16181A to #1F2A2A), soft mist layers, restrained low-saturation palette, subtle starlight, flat-meets-watercolor shading, calm and spacious composition with the horizon and focal elements kept in the central half of the frame, two open flat areas on the left and right thirds for character tokens, the vertical centre line kept quiet and low-contrast, edges gently vignetted, strictly NO people, NO creatures, NO text, NO Chinese characters, NO calligraphy, NO seals, NO UI, NO frames, NO watermark.
```

下表「主题描述」接在前缀后面。

## 三、逐场景提示词

### 1. 演武

| 文件名 | 场景 | 主题描述（英文，接在前缀后） |
| --- | --- | --- |
| `arena.webp` | 青云演武场 | Scene: a sect training courtyard at night, polished stone sparring floor with faint concentric carved rings, two wooden practice posts at far left and right edges, distant pine silhouettes and a low pavilion roofline on the horizon, faint jade-green (#4AA38E) lantern glow. |

### 2. 秘境历练（11 处，各一张）

| 文件名 | 场景 | 主题描述（英文，接在前缀后） |
| --- | --- | --- |
| `map_qingshilin.webp` | 青石林 | Scene: a forest of tall weathered blue-grey stone pillars among sparse pines, mossy flat stone ground, cold moonlight between the pillars, muted slate-blue and moss-green accents. |
| `map_baiyushan.webp` | 白羽山 | Scene: a high windy mountain ridge at night with drifting white feathers in the air, pale granite ledges, a sea of clouds below, distant snowy peaks, silver-white accents. |
| `map_cuiweihantan.webp` | 翠微寒潭 | Scene: a still emerald cold pool in a deep jade valley, thin ice rim and hovering frost mist, reflections of stars on the black water, flat rock banks on both sides, emerald and icy cyan accents. |
| `map_zixiaodi.webp` | 紫霄古栈 | Scene: an ancient wooden plank walkway bolted to a sheer cliff face, broken railings, a bottomless violet abyss of clouds, faint purple (#7B6AA8) mist glow, hanging vines. |
| `map_youhuangjianzhong.webp` | 幽篁剑冢 | Scene: a dark bamboo grove where countless rusted swords stand planted in the ground like grave markers, thin wisps of pale ghost-light, fallen bamboo leaves, cold green-grey accents. |
| `map_chiyandangu.webp` | 赤焰丹谷 | Scene: a volcanic valley with cracked basalt terraces, glowing lava seams, an abandoned stone alchemy furnace half-buried on the far horizon, drifting embers, ember-red and amber accents kept dim. |
| `map_moyingu.webp` | 魔音荒谷 | Scene: a barren canyon of wind-carved hollow rock spires full of holes, dust carried by wind, a cave mouth on the horizon, dissonant sound-wave ripples suggested by curved mist bands, desaturated ochre and bruised violet accents. |
| `map_chenxingguze.webp` | 沉星古泽 | Scene: a vast ancient marsh at night where fallen star fragments glow faintly beneath shallow dark water, reeds and dead trees, mirror-like water with constellations reflected, deep indigo and soft starlight-gold accents. |
| `map_xuanmingshuangya.webp` | 玄冥霜崖 | Scene: a frozen black cliff edge with icicles and frost-covered rock shelves, a howling blizzard veil in the distance, aurora-like pale blue haze, icy blue-white accents. |
| `map_tianqueyixu.webp` | 天阙遗墟 | Scene: ruins of a celestial palace floating among clouds, broken white jade stairs and toppled pillars, a cracked gate arch on the horizon, faint antique gold (#D4A853) light from the ruins. |
| `map_jieyuan.webp` | 界渊古阵 | Scene: the edge of a world-rift, an enormous ancient circular formation carved into dark bedrock, its rune lines faintly glowing, a torn starry void opening in the sky above the horizon, cold violet-teal accents. |

### 3. 宗门禁地（6 重，各一张，逐层更凶险）

| 文件名 | 场景 | 主题描述（英文，接在前缀后） |
| --- | --- | --- |
| `forbidden_1.webp` | 第 1 重 · 守炉铜人 | Scene: an underground forge hall inside a sect's forbidden grounds, a giant cold bronze furnace on the horizon, bronze chains hanging from the ceiling, scorched stone floor, dull bronze accents. |
| `forbidden_2.webp` | 第 2 重 · 玄木长老影 | Scene: a sealed ancient woodland hall with enormous dark tree roots grown through stone walls, hanging talisman cords without writing, faint green spirit motes, dark wood-green accents. |
| `forbidden_3.webp` | 第 3 重 · 霜衣守关人 | Scene: a frost-sealed corridor gate with frozen waterfalls on both walls, an empty ice throne far back, snow drifting through a broken roof, pale cyan accents. |
| `forbidden_4.webp` | 第 4 重 · 赤霄剑影 | Scene: a crimson-lit sword pavilion with hundreds of floating sword silhouettes arranged in a ring high above, scorched lacquered floor, faint red (#D6554B) glow kept dim. |
| `forbidden_5.webp` | 第 5 重 · 镇岳古傀 | Scene: a colossal mountain-carved hall with giant dormant stone puppet statues lining the far walls, heavy square pillars, dust in shafts of moonlight, earthen ochre accents. |
| `forbidden_6.webp` | 第 6 重 · 界域镇守 | Scene: the deepest forbidden chamber, a circular sealing altar suspended over a dark void, broken chains drifting, a cracked starry sky dome, solemn gold and deep violet accents. |

### 4. 问鼎碑

| 文件名 | 场景 | 主题描述（英文，接在前缀后） |
| --- | --- | --- |
| `tower.webp` | 问鼎碑 | Scene: a towering blank stone stele on a vast mountaintop plaza, the stele face completely smooth and without any carving, rows of bronze ding cauldrons fading into mist at both sides, night sky full of stars, antique gold accents. |

### 5. 论剑台（6 派投影，各一张）

| 文件名 | 场景 | 主题描述（英文，接在前缀后） |
| --- | --- | --- |
| `sword_arena_qingyun.webp` | 青云剑宗 | Scene: an open-air sword-dueling platform above a sea of clouds, flying sword-shaped cloud streaks, distant floating peaks, clean jade-green and moonlight-white accents, mood of clarity. |
| `sword_arena_badao.webp` | 霸刀门 | Scene: a black iron dueling platform in a rugged quarry canyon, giant broken saber blades planted in the cliffs, sparks drifting, dark iron-grey and dim forge-orange accents, mood of unstoppable force. |
| `sword_arena_yuling.webp` | 御灵谷 | Scene: a mossy circular dueling ground in a misty spirit valley, ancient trees and glowing spirit flowers at the edges, fireflies, soft verdant green accents, mood of harmony with nature. |
| `sword_arena_zhenyue.webp` | 镇岳宗 | Scene: a massive square stone dueling platform carved into a mountain summit, thick rock walls and boulders, heavy clouds pressing low, earthen brown and stone-grey accents, mood of immovable steadiness. |
| `sword_arena_xingluo.webp` | 星罗阁 | Scene: an observatory dueling terrace with a large bronze armillary sphere far behind, star-chart lines faintly etched in the floor (no text), a vivid night sky with clear constellations, starlight-blue and pale gold accents. |
| `sword_arena_yingyue.webp` | 影月派 | Scene: a silent dueling platform on a lake under a huge pale moon, long shadows, drifting veils of mist, dark willow silhouettes, silver moonlight and deep blue-black accents, mood of stealth. |

### 6. 万宝商盟（4 阁，傀儡试炼）

| 文件名 | 场景 | 主题描述（英文，接在前缀后） |
| --- | --- | --- |
| `commerce_foundation.webp` | 筑基阁 · 木甲人 | Scene: a merchant guild's wooden puppet-testing hall, polished timber floor, racks of wooden gears and carved limbs at the edges, warm dim lantern light, wood-brown accents. |
| `commerce_jindan.webp` | 金丹阁 · 铁甲人 | Scene: an iron-clad trial chamber inside a merchant tower, riveted iron walls, hanging counterweights and pulleys, cold steel-grey light with a faint gold trim. |
| `commerce_yuanying.webp` | 元婴阁 · 铜甲人 | Scene: an opulent bronze trial vault, bronze wall panels with abstract cloud patterns (no characters), stacked treasure chests at the far edges, warm bronze and gold accents kept dim. |
| `commerce_sealed.webp` | 云雾封印 · 银甲人 | Scene: a sealed silver hall veiled in swirling clouds, silver lattice screens, floating sealing rings of light, cool silver-white and pale cyan accents, mysterious mood. |

### 7. 通用兜底

| 文件名 | 场景 | 主题描述（英文，接在前缀后） |
| --- | --- | --- |
| `generic.webp` | 斗法 | Scene: an open wilderness plateau at night, low rolling hills, sparse grass and scattered stones, a wide starry sky with a faint milky way, neutral ink-teal palette with a hint of jade, suitable for any battle. |

## 四、接入方式

1. 图片放入 `apps/web/public/assets/battle/scenes/`，文件名与上表一致。
2. 打开 `apps/web/src/lib/battle_scenes.json`，把对应场景的 `"ready": false` 改为 `"ready": true`。
3. 没改为 `true` 的场景继续使用统一夜色兜底图 `/assets/lobby/scene_night.webp`，不会出现破图。
4. 验证：本地 `http://localhost:5190/?battlePreview=1&ally=3&enemy=3&scene=<场景 id>` 可直接预览，例如 `scene=map.qingshilin`、`scene=swordArena.xingluo`、`scene=commerce.sealed`。请分别在手机竖屏（375px）和桌面（1280px）各看一次，确认中线清爽、两侧头像清楚。

## 五、头像（另行提供）

人物、灵兽、怪物头像由单独的素材库提供，本包不含。接入后，战报名单中的 `portrait` 字段填图片路径即可；缺图时自动显示名字首字。

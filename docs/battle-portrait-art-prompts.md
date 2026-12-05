# 星罗阵缺失头像 · 生图提示词素材包

这个包只管**战斗中还没有头像的单位**，共 28 张。不包括场景背景（另有 `battle-scene-art-prompts.md`），也不包括已经有图的单位：怪物 120、灵兽各形态、商盟四种傀儡、宗门 NPC。

画风与《川国异闻录》怪物库保持一致，这样同一场战斗里人物和怪物站在一起不会显得割裂。

## 一、统一规格

| 项目 | 要求 |
| --- | --- |
| 主图 | 512×512，透明底 `.webp`（真 alpha，不要白底或棋盘格） |
| 缩略图 | 128×128，用同一张主图缩小，构图不变（行动条使用） |
| 构图 | 头肩半身像，居中，主体长边约占画布 82%；头部在画面上半部分中央 |
| 圆形裁切 | 行动条会把头像裁成圆形，**识别特征（发冠、兵器、面具、纹样）必须在中央圆内** |
| 画风 | 工笔细墨线 + 克制的矿物水彩：青玉、浅黛、象牙、淡金，少量朱砂 |
| 禁止 | 文字、汉字、印章、边框、背景景物、水印、Logo |
| 放置 | 主图放 `apps/web/public/assets/portraits/battle/`，缩略图放 `apps/web/public/assets/portraits/thumb/`，两个文件同名 |

### 推荐流程：6 宫格拼图

和怪物库的做法相同：一次生成 **1536×1024 的 3×2 宫格**，每格放一个角色，再切成 6 张 512×512。下面第三节已经按每组最多 6 个角色分好，一组对应一张宫格图。

宫格模式要在前缀之后再加这一句：

```
Layout: a 3x2 grid sprite sheet on a 1536x1024 transparent canvas, one character per 512x512 cell, each centered with generous padding, no grid lines, no labels.
```

## 二、统一画风前缀（每条都先贴这一段）

```
Head-and-shoulders character portrait for a xianxia (Chinese cultivation fantasy) turn-based battle game, gongbi fine ink linework with restrained mineral watercolor washes, palette of celadon jade, pale indigo, ivory and soft gold with small touches of cinnabar, centered bust composition, subject fills about 82% of the canvas, key identifying features kept inside the central circle so it reads well in a circular crop, clean silhouette, true transparent background, strictly NO text, NO Chinese characters, NO seals, NO frame, NO scenery, NO watermark.
```

下表的「角色描述」接在前缀后面。

## 三、逐张提示词

### 第 1 组：主角与通用试炼（6 张）

| 文件名 | 单位 | 用在哪里 | 角色描述（英文，接在前缀后） |
| --- | --- | --- | --- |
| `player_wuming.webp` | 无名散修（玩家） | 所有玩家方战斗 | Character: a young male wandering cultivator matching the existing standing art, calm gentle face with a faint smile, dark brown eyes, dark hair in a high topknot with a slender jade hairpin and a few loose strands, layered ivory hanfu with celadon-green bamboo-leaf embroidered lapels and thin gold cloud trim, a hint of a green sash at the bottom edge, serene and modest presence. |
| `dummy_body.webp` | 锻体木人 | 演武（锻体） | Character: a sturdy wooden training dummy carved from pale pine, simple round head with a carved calm face, thick wooden shoulders wrapped with hemp rope bindings, worn dents from fist strikes, natural wood tones with faint celadon spirit glow in the carved eye slits. |
| `dummy_qi.webp` | 练气木人 | 演武（练气） | Character: a refined wooden training dummy of dark lacquered wood, carved face with closed eyes, shoulders inlaid with thin jade circuit lines that glow softly, a paper-free blank talisman cord hanging from the neck, a soft cyan qi mist around the head. |
| `dummy_foundation.webp` | 筑基木人 | 演武（筑基） | Character: an imposing wooden training puppet of ironwood with bronze joint caps, carved stern face, shoulder plates engraved with abstract cloud patterns (no characters), a small floating jade disc above the brow, steady pale gold aura. |
| `guardian_left.webp` | 守关护法·左 | 禁地、问鼎碑、论剑台的随从 | Character: a stern middle-aged sect guardian elder, square jaw, short grey-streaked beard, hair bound under a black gauze crown, dark indigo armored robe with bronze shoulder guards, holding a long glaive whose blade rises behind the left shoulder, vigilant gaze turned slightly to the right. |
| `guardian_right.webp` | 守关护法·右 | 同上 | Character: a cold-eyed female sect guardian, sharp features, hair in a tight bun with a silver crown pin, pale grey armored robe with celadon trim, a straight sword hilt rising behind the right shoulder, one hand forming a sword-seal gesture at chest height, gaze turned slightly to the left. |

> 左、右护法设计成一对，面朝方向相反，同场出现时互相呼应。

### 第 2 组：执法弟子（6 派，各 1 张）

叛出宗门后，路上截杀的就是这些执法弟子。他们是**活人**，穿本门的正式服装，表情冷峻。

| 文件名 | 宗门 | 角色描述（英文，接在前缀后） |
| --- | --- | --- |
| `enforcer_qingyun.webp` | 青云剑宗 | Character: a young sword-sect enforcement disciple, cold resolute face, hair in a high ponytail with a white jade crown, white and jade-green sect robe with cloud-pattern collar, a sword hilt with green tassel over the shoulder, faint cloud-sword qi streaks. |
| `enforcer_badao.webp` | 霸刀门 | Character: a burly saber-sect enforcement disciple, scarred brow, shaved sides with a bound top knot, black iron lamellar over a dark red robe, a massive broad saber resting on the shoulder, dim forge-orange highlights. |
| `enforcer_yuling.webp` | 御灵谷 | Character: a spirit-taming sect enforcement disciple, sharp watchful eyes, hair braided with leaves and a wooden crown, moss-green layered robe with fur collar, a small spirit fox curled on the shoulder baring fangs. |
| `enforcer_zhenyue.webp` | 镇岳宗 | Character: a body-tempering sect enforcement disciple, broad neck and shoulders, close-cropped hair under a stone-grey headband, earthen brown robe opened at the chest showing faint rock-like skin patterns, heavy stone bracers. |
| `enforcer_xingluo.webp` | 星罗阁 | Character: a star-observing sect enforcement disciple, aloof face, long hair under a tall indigo star crown, deep blue robe with constellation dots (no text) and pale gold trim, a small floating bronze star disc beside the head. |
| `enforcer_yingyue.webp` | 影月派 | Character: a shadow-moon sect enforcement disciple, half face covered by a dark veil mask, narrow silver eyes, black and moon-silver close-fitting robe with hood, twin short blades crossed behind the shoulders, faint crescent moonlight rim. |

> 预算有限时，可以只出一张通用的 `enforcer_generic.webp`（灰黑执法服加令牌腰牌，不要文字），六派共用。

### 第 3 组：宗门禁地 6 重守关者（各 1 张，越往后越凶险）

禁地要求金丹境才能进入，这些守关者的气势应该明显强过普通怪物。

| 文件名 | 单位 | 角色描述（英文，接在前缀后） |
| --- | --- | --- |
| `forbidden_1.webp` | 守炉铜人 | Character: a towering bronze golem guardian of a sealed furnace, featureless helmet-like face with two glowing ember eye slits, thick riveted bronze shoulders with soot stains, faint heat shimmer, dull bronze and ember-red palette. |
| `forbidden_2.webp` | 玄木长老影 | Character: the lingering shade of an ancient wood-cultivating elder, translucent body woven from dark roots and bark, long beard like hanging moss, hollow green-glowing eyes, tree-ring patterns on the skin, faint drifting spirit motes. |
| `forbidden_3.webp` | 霜衣守关人 | Character: a gaunt gate-keeper in frost-encrusted white robes, pale blue skin, long white hair frozen into icicle strands, eyes covered by a thin ice blindfold, frost mist pouring from the collar, icy cyan palette. |
| `forbidden_4.webp` | 赤霄剑影 | Character: a sword phantom shaped like a faceless swordsman made of crimson sword-light, flowing red silhouette robes, a halo of small floating blades behind the head, sharp burning outline, crimson and dark lacquer palette. |
| `forbidden_5.webp` | 镇岳古傀 | Character: an ancient mountain-guarding stone puppet, massive square head carved like a temple guardian mask, cracked granite shoulders bound by rusted iron chains, moss in the cracks, faint ochre glow in the deep eye sockets. |
| `forbidden_6.webp` | 界域镇守 | Character: the supreme warden of the realm boundary, a solemn armored figure with a tall gold crown and a veiled face showing only glowing violet eyes, deep violet and gold layered armor robes, broken sealing chains floating around the shoulders, a cracked starry halo behind the head, overwhelming presence. |

### 第 4 组：问鼎碑守碑人（20 层，按层段分 4 张）

问鼎碑一共 20 层，从锻体境就能挑战。守碑人按层段分 4 张图，**同一个形象逐段升级**，玩家往上爬时能看出对手越来越强。

| 文件名 | 层段 | 角色描述（英文，接在前缀后） |
| --- | --- | --- |
| `tower_1.webp` | 第 1–5 层 | Character: a stele-guardian spirit in the form of a plain grey-robed scholar warrior, calm face half-formed from smooth stone, simple cloth headband, a short bronze ruler-shaped weapon at the shoulder, faint grey stone dust aura. |
| `tower_2.webp` | 第 6–10 层 | Character: the same stele-guardian spirit grown stronger, face more defined with stone-carved features, grey-blue robe with bronze cloud-pattern collar, a bronze ding-shaped emblem on the chest (no text), pale celadon aura. |
| `tower_3.webp` | 第 11–15 层 | Character: the stele-guardian spirit as a stern stone general, stone crown with jade inlay, layered slate armor over dark blue robes, glowing jade lines running across the stone skin, steady gold-green aura. |
| `tower_4.webp` | 第 16–20 层 | Character: the stele-guardian spirit at its apex, a majestic figure of polished dark stone and gold, tall ding-cauldron-shaped crown, eyes glowing antique gold, a radiant halo resembling a smooth blank stele behind the head, imposing and dignified. |

### 第 5 组：论剑台六派历史投影（各 1 张）

论剑台的对手是各派历代「见证者」留下的**历史投影**，不是活人。所以统一做成**半透明、带微光轮廓**的灵影质感，和第 2 组的执法弟子明显区分开。

在每条描述后面都加这一句：

```
Rendered as a semi-translucent spirit projection with a soft glowing outline and faint light motes, lower body fading into mist.
```

| 文件名 | 宗门 | 宗门风格 | 角色描述（英文，接在前缀后） |
| --- | --- | --- | --- |
| `arena_qingyun.webp` | 青云剑宗 | 剑修 · 云起剑鸣 | Character: a legendary sword-sect master witness, serene elder with long white hair loose behind a jade crown, flowing white and jade-green robes, a slender sword raised vertically before the face, cloud-shaped sword qi spiraling around. |
| `arena_badao.webp` | 霸刀门 | 刀修 · 玄铁为骨 | Character: a legendary saber-sect master witness, fierce weathered face with a thick beard, black iron armor fused with the shoulders like bone, an enormous dark iron saber across the back, sparks drifting. |
| `arena_yuling.webp` | 御灵谷 | 御兽 · 万物有灵 | Character: a legendary spirit-taming master witness, gentle ageless woman with flower-woven hair, verdant layered robes, a spirit crane spreading its wings behind her shoulders and a tiny deer spirit at her collar, glowing fireflies. |
| `arena_zhenyue.webp` | 镇岳宗 | 炼体 · 身如山岳 | Character: a legendary body-tempering master witness, colossal broad-shouldered man with a calm face, skin patterned like mountain rock strata, simple earthen sash robe, arms folded, a faint mountain silhouette rising behind him. |
| `arena_xingluo.webp` | 星罗阁 | 灵法 · 观天列宿 | Character: a legendary star-reading master witness, wise scholar with a long thin beard and tall star crown, deep indigo robe dotted with constellations (no text), a small bronze armillary sphere floating at one shoulder, starlight-blue glow. |
| `arena_yingyue.webp` | 影月派 | 身法 · 月下无声 | Character: a legendary shadow-moon master witness, slender figure in a moon-silver hooded robe, face mostly in shadow except calm silver eyes, a crescent blade held reverse-grip near the cheek, a large pale crescent moon halo behind. |

## 四、接入方式（图到位后由开发接）

1. 主图放进 `apps/web/public/assets/portraits/battle/`，缩略图放进 `apps/web/public/assets/portraits/thumb/`，文件名严格按上表。
2. 战报名单里的 `portrait` 字段只用于展示，不影响结算。各玩法的单位接到哪个文件：

   | 玩法 | 单位 | 对应文件 |
   | --- | --- | --- |
   | 所有战斗 | 玩家方 | `player_wuming` |
   | 演武 | 木人 | `dummy_body`、`dummy_qi`、`dummy_foundation` |
   | 宗门禁地 | 守关者 | `forbidden_1`–`forbidden_6` |
   | 禁地、问鼎碑、论剑台 | 随从 | `guardian_left`、`guardian_right` |
   | 问鼎碑 | 守碑人 | `tower_1`–`tower_4`，按层段 |
   | 论剑台 | 投影 | `arena_<宗门>` |
   | 执法弟子截杀 | 执法弟子 | `enforcer_<宗门>`，或通用的 `enforcer_generic` |

3. 头像要通过静态配置接入（由开发在对应的 json 里加 `portrait` 字段），不要在页面代码里硬编码文件名。
4. 还没有图的单位继续显示名字首字，不会出现破图。可以分批交付，到一张接一张。
5. 验证：在 `http://localhost:5190/?battlePreview=1&ally=3&enemy=3` 预览，手机竖屏 375px 和桌面 1280px 各看一次。重点看行动条的圆形缩略图，确认识别特征没有被裁掉。

## 五、待定事项

- **玩家头像只做一张。** 现在游戏里没有捏脸或头像选择系统，所以先按现有的「无名散修」立绘出一张。以后要不要加男女或多款头像供选择，属于玩法设计决定，到时候再补。
- **执法弟子要 6 派各一张，还是 1 张通用？** 按预算决定，两种方案的文件名都已经留好。

# 现代极简修仙视觉规范与 GPT 美术清单（ART_SPEC）

本文档用于统一 **GPT（美术资源制作）** 与 **GLM（前端样式实现）** 的视觉标准，确保所有插画、地图、图标与 UI 界面风格高度一致，呈现克制、清雅、有代入感的现代极简修仙美学。

## 1. 视觉定位与色彩 Token

摒弃传统文字修仙的“纯黑底 + 刺眼荧光绿/大红字”，采用**“温润宣纸 + 玄墨留白 + 低饱和东方传统色”**体系，并同步支持深墨夜间模式。

| Token 名称 | 浅色宣纸主题（默认） | 深墨夜间主题 | 用途说明 |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F5F2EB`（宣纸暖白） | `#16181A`（深墨玄青） | 全局底色 |
| `--bg-card` | `#FCFBF8`（素笺白） | `#1F2326`（黛灰） | 信息卡片背景 |
| `--border-subtle` | `#E3DDD1`（淡绢灰） | `#2E3438`（石青边） | 细边框与分隔线 |
| `--text-primary` | `#232526`（徽墨黑） | `#E8E4DC`（月白） | 主标题、核心数值 |
| `--text-secondary` | `#6B6860`（淡墨灰） | `#9A968E`（烟灰） | 次要文案、说明提示 |
| `--accent-jade` | `#2E7D6B`（青玉） | `#4AA38E`（碧玉） | 灵气、正向增益、选中态 |
| `--accent-cinnabar` | `#B83B32`（朱砂） | `#D6554B`（绛红） | 寿元警示、渡劫、叛门仇恨、重伤 |
| `--accent-gold` | `#B58938`（鎏金） | `#D4A853`（赤金） | 境界突破反馈与核心按钮 |

### 品级与品质

境界色使用[境界颜色与物品品级 V1.0](realm_grade_spec_v1.md)的十档 token。品质显示为中性副标签。

### 排版与微动效规范

- **字体搭配**：标题与境界名称使用衬线宋体/楷体风（如 `Noto Serif SC`），正文与数值使用清晰无衬线体（如 `PingFang SC` / `Noto Sans SC`），所有跳动数字强制使用 `tabular-nums` 等宽数字防抖动。
- **前端轻量动效**：插画本身保持静态高清，由前端 CSS 叠加低频呼吸光晕（4 秒循环）、微弱飘浮灵气光点与流畅进度条，兼顾代入感与低耗电。

---

## 2. 给 GPT 的统一画风 Prompt 模板

每次让 GPT 生成资源时，**必须拼接以下固定风格锚点**，严禁随意更换画风描述词。

### 2.1 场景 / 打坐主插画通用模板（英文效果最稳）

```text
[Subject description here], modern minimalist Chinese ink-wash (Guofeng) editorial illustration, serene Xianxia cultivation atmosphere, warm rice-paper beige background (#F5F2EB) with generous negative space, subtle muted jade green (#2E7D6B) and antique gold (#B58938) energy accents, crisp delicate linework, flat-meets-watercolor minimal shading, clean composition, strictly NO text, NO Chinese characters, NO calligraphy, NO labels, NO UI borders, NO watermarks.
```

### 2.2 图标 / 徽章通用模板

```text
[Icon subject here], minimalist Chinese Xianxia flat vector emblem icon, refined ink lineart with subtle antique gold (#B58938) and jade (#2E7D6B) accents, centered composition, clean solid background (for transparent PNG extraction), high readability at small mobile sizes, strictly NO text, NO characters, NO shadows, NO clutter, NO watermarks.
```

---

## 3. 川国篇首期美术资产清单（MVP 最小闭环）

所有资产最终均存放于 `apps/web/public/assets/` 对应子目录下，采用 **WebP**（插画与地图）或 **PNG 透明底**（图标与徽章）格式。

### 3.1 境界打坐主插画（6 张，随境界自动切换）

| 文件路径 | 对应境界 | 画面核心意象 | 比例 / 尺寸 |
| :--- | :--- | :--- | :--- |
| `assets/realm/realm_mortal.webp` | 凡人 | 素衣少年静坐青石之上，远山微雾，无灵气光效 | 1:1（1024×1024） |
| `assets/realm/realm_body.webp` | 锻体 | 瀑布或松林下打坐，周身隐现淡琥珀色气血微光 | 1:1（1024×1024） |
| `assets/realm/realm_qi.webp` | 练气 | 盘坐山巅，一缕青玉色灵气环绕周身汇聚丹田 | 1:1（1024×1024） |
| `assets/realm/realm_foundation.webp` | 筑基 | 脚下浮现极简青玉莲台/道台，灵气凝实如薄雾 | 1:1（1024×1024） |
| `assets/realm/realm_jindan.webp` | 金丹 | 丹田处悬起一枚温润鎏金内丹虚影，云海翻涌 | 1:1（1024×1024） |
| `assets/realm/realm_yuanying.webp` | 元婴初期 | 眉心/头顶隐现半透明淡金元婴光影，天地灵潮汇聚 | 1:1（1024×1024） |

### 3.2 川国大地图底图（1 张）

| 文件路径 | 用途 | 画面核心意象 | 比例 / 尺寸 |
| :--- | :--- | :--- | :--- |
| `assets/map/chuanguo_map.webp` | 川国大地图 | 现代极简水墨俯视舆图：中部平原国都地形、四周六座风格各异的山峰/林谷与远方古传送阵废墟，留白充足便于前端叠加节点坐标，**无任何文字标注** | 9:16（1080×1920） |

### 3.3 川国六大门派徽章（6 枚，透明底 PNG）

| 文件路径 | 门派 | 图形意象 | 尺寸 |
| :--- | :--- | :--- | :--- |
| `assets/sects/sect_qingyun.png` | 青云剑宗 | 云纹托起一柄极简长剑 | 256×256 |
| `assets/sects/sect_badao.png` | 霸刀门 | 断山意象与厚重战刀剪影 | 256×256 |
| `assets/sects/sect_yuling.png` | 御灵谷 | 灵兽双瞳与环绕灵叶纹 | 256×256 |
| `assets/sects/sect_zhenyue.png` | 镇岳宗 | 巍峨山岳与玄盾印记 | 256×256 |
| `assets/sects/sect_xingluo.png` | 星罗阁 | 极简星象罗盘与玉珠 | 256×256 |
| `assets/sects/sect_yingyue.png` | 影月派 | 弦月与掠影轻羽 | 256×256 |

### 3.4 核心系统极简图标集（透明底 PNG，128×128）

- **五行灵根（5 枚）**：`assets/icons/root_metal.png`（金锋）、`root_wood.png`（青叶）、`root_water.png`（水波）、`root_fire.png`（赤焰）、`root_earth.png`（山岩）。
- **聚灵法阵（1 枚）**：`assets/icons/spirit_array.png`（极简青玉八卦/圆阵，供前端做慢速旋转动画）。
- **装备 6 槽位占位图（6 枚）**：`slot_weapon.png`、`slot_armor.png`、`slot_helm.png`、`slot_ring.png`、`slot_boots.png`、`slot_necklace.png`（淡墨线描）。
- **高频物资与功能（6 枚）**：`item_spirit_stone.png`（灵石）、`item_raw_ore.png`（原石）、`item_pill.png`（丹药瓶）、`item_herb.png`（灵草）、`item_artifact.png`（本命法宝鼎/塔）、`item_beast.png`（灵兽剪影）。

---

## 4. 美术资源交付验收标准

1. **零文字污染**：任何插画、地图和图标中均不得出现 AI 生成的乱码汉字或英文标注。
2. **风格一致性**：6 张打坐插画的背景色调（`#F5F2EB`）与线条粗细需保持一致，避免出现“一张油画、一张二次元、一张水墨”的割裂感。
3. **体积控制**：单张 WebP 插画压缩至 `<= 200KB`，单张 PNG 图标 `<= 30KB`，确保手机端首屏秒开。


### 境界与物品品级

实体主色、昼夜文字色与描边以 [V1.0 规范](realm_grade_spec_v1.md) 为准。顺序为灰、白、绿、蓝、紫、金、淡青、深青、红、橙。浅底白色和淡青文字以不透明深墨承托。品质、五行、血量、神识、选中、警示与增减反馈保持独立的视觉语义。

### 属性展示 V1

属性面板、换装比较、店铺与战报沿用已验收的布局和品级色。攻击等绝对属性保留小数，详细提示最多显示六位。面板概率用百分号，装备与养成提供的平加概率用“个百分点”。装备详情区分本体（+0）、强化增量与当前贡献。战报保留结算时的数值快照。参见 [属性系统 V1](attribute_system_v1_spec.md)。

# 大厅 V2 · 待补素材清单

来源：`chuanguo_lobby_v2_delivery.zip`（大厅设计与接入规范 §5、§6、§8）。
首页已按设计接入，以下各项均已补齐，保留记录。补齐后放到对应路径，替换即可生效（竖屏背景需要再接一次代码，见备注）。

## 共同画风（每条提示词前都加这一段）

> 《川国修仙录》现代极简国风修仙端游美术。工笔淡墨、青绿淡彩、暖宣纸 #F5F2EB、浅黛 #5B6467、青玉 #2E7D6B、淡鎏金 #B58938、克制朱砂 #B83B32。柔和细墨轮廓，低饱和，干净留白。禁止文字、数字、水印、UI、边框、粗黑描边、厚重金边、霓虹和西式魔幻。只输出当前指定的一张独立素材，不输出方案展示板或拼图。

## 一、手机竖屏背景（已完成）

白天、夜间两张竖图已由用户提供（853×1844），2026-12-06 压缩后放入 `apps/web/public/assets/lobby_v2/backgrounds/lobby_bg_portrait.webp`、`lobby_bg_night_portrait.webp`，手机竖屏（宽 ≤ 900px 且竖向）自动切换。
已知差异：夜间竖图的构图与白天不同，圆形石台位置偏低，人物看起来坐在石台上方的云雾处；如需完全一致，可按白天竖图同构重绘夜景。

## 二、四个场景入口高清图（已完成）

师门、洞府、地图、功法四张已由用户重绘（1254×1254 透明母版），2026-12-06 等比缩到 768×768 透明 WEBP 替换 `apps/web/public/assets/lobby_v2/landmarks/hall_landmark_{sect,cave,map,gongfa}.webp`。用 768 而不是包里规定的 512，是为了在高分屏上不发糊；功法一张 106 KB，略超 100 KB 的建议值。

## 三、暂不需要

- 四张 `hall_landmark_*_active.webp` 高亮图：规范允许用 CSS 提亮代替，首页已这样做，不用补。
- `quick_friend.png` 道友图标：道友系统还没开放，按规范首页隐藏该入口，等系统上线时再补（128×128 PNG 透明，提示词：两名古装修士并肩拱手的独立小图标，轮廓简洁，无文字）。

## 包里没有放进项目的文件

只复制了首页实际用到的 26 张图。以下没有放进项目：远/中/近分层背景 6 张（首版按规范用完整合成底图，不做视差）、`realm_reference/` 境界备查图 6 张（与项目现有境界插画重复）、渡劫过程/成功/失败 3 张（项目已有渡劫演出图）、`panel_mingjian_top`、`panel_bottom_action`、`seal_title_small`、`seal_tribulation`、`tribulation_lightning_fx`、`badge_lock_gold`、`badge_new_jade`、`badge_notify_cinnabar`、`stat_weather` 与上面提到的草稿高亮图和道友图标。之后需要哪张可以再从素材包里取。

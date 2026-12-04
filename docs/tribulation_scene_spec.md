# 渡劫界面设计与动态素材提示词（v1）

参考图：崖顶盘坐的白衣修士，人物位于画面右侧，左侧是云海与留白，右上角劫云翻滚，一道雷正劈向头顶。
现有实现：`BreakthroughCelebrationOverlay.tsx` 与 `tribulation.css`，分三段：process → success / fail，三张静态 webp。
本版做两件事：把三张静态背景换成**动态场景**，并重排界面层级。玩法、成功率与结算均不改动，结果仍以服务端回执为准。

---

## 1. 界面流程

| 阶段 | 时长 | 画面（素材） | UI |
| --- | --- | --- | --- |
| ① 劫云压境 | 进入后约 0–0.8s | `process` 循环，云层翻涌，远处有闷雷 | 左侧显示「天雷将至」和第一句播报，三枚雷印全灰 |
| ② 三道天雷 | 0.8s / 1.6s / 2.5s（沿用现有 beat） | 同一循环素材，前端在每个 beat 叠加一次落雷闪白 | 雷印逐枚点亮（朱砂色），护体光环随之震颤 |
| ③ 等待回执 | 回执未到之前 | `process` 继续循环 | 「静候天道回执」，12 秒后显示返回按钮（沿用现逻辑） |
| ④a 渡劫成道 | 回执成功后 | 交叉淡入 `success`：一次性动画，结束后停在柔光循环 | 金色「渡」印，展示境界、寿元与属性变化，按钮「稳固道心」 |
| ④b 渡劫受挫 | 回执失败后 | 交叉淡入 `fail`：一次性动画，结束后停在冷雨循环 | 朱砂「伤」印，展示修为扣除、重伤状态和历劫悟道加成，按钮「静心疗伤」 |

- **落雷节奏由前端控制**：每到一个 beat，叠加一层全屏白光，80ms 内从 0.85 透明度退为 0，同时画面抖动 2px、持续 120ms。动态素材里的雷只负责营造氛围，不需要和 beat 逐帧对齐。
- **转场方式**：process 切到结果素材时做 400ms 交叉淡入。三套素材的机位、崖壁和人物位置保持一致（见 §3 一致性要求），切换时不会跳。
- **减弱动效**：开启 `prefers-reduced-motion` 时使用每段素材的首帧静态海报（poster），关闭闪白与抖动，只保留文字渐显。

## 2. 布局

### 桌面（≥1280px，16:10 素材，`object-fit: cover`，焦点 `70% 55%`）

```
┌───────────────────────────────────────────────────────────┐
│  [左侧墨色渐隐 0→55%]                  劫云 / 雷           │
│  ┌──────────────┐                        ⚡                │
│  │ 渡 印         │                         ╲               │
│  │ 天雷将至      │                          ●  修士（右 1/3）│
│  │ 练气圆满→筑基 │                        ▄▄▄▄ 崖          │
│  │ ◉ ◉ ○ 雷印    │                                         │
│  │ 播报一句      │                                         │
│  └──────────────┘                                          │
└───────────────────────────────────────────────────────────┘
```
- 信息面板宽 420px，靠左，距左边 6vw，垂直居中。背景用 `--bg-card` 15% + `backdrop-filter: blur(6px)`；process 阶段只保留文字，不加卡片底。
- 左侧加一层 `linear-gradient(90deg, #0f1414cc, transparent 55%)`，保证文字对比度。素材左侧本身就是云海留白，所以不会挡住人物。

### 手机竖屏（375–430px，9:16 素材，焦点 `50% 62%`）

```
┌─────────────┐
│ 天雷将至     │ ← 上部压在劫云暗区，文字白色
│ ◉ ◉ ○       │
│    ⚡        │
│     ╲       │
│      ●  修士│ ← 人物位于下方 40%–70%
│   ▄▄▄▄ 崖   │
│┌───────────┐│ ← 结果阶段：底部抽屉，高 58dvh
││ 渡劫成道…  ││
│└───────────┘│
└─────────────┘
```

## 3. 素材规格（交给 GPT 美术）

| 文件（建议路径 `apps/web/public/assets/tribulation/`） | 内容 | 比例 / 尺寸 | 帧数 / 时长 | 循环 |
| --- | --- | --- | --- | --- |
| `process_wide` / `process_tall` | 劫云翻滚，雷光劈落 | 16:10 1600×1000 / 9:16 900×1600 | 12fps，36–48 帧（3–4s） | 无缝循环 |
| `success_wide` / `success_tall` | 雷化金光、云开见天 | 同上 | 12fps，前段约 3s 一次性 + 尾段约 2s 循环 | 尾段循环 |
| `fail_wide` / `fail_tall` | 护体破碎、伏地、冷雨 | 同上 | 同上 | 尾段循环 |

**格式**：GIF 只有 256 色，水墨渐变会出现色带，而且文件大，单张常超过 10MB。请让 GPT 尽量额外导出 **MP4 或 PNG 序列**，我们这边再转成 **WebM/MP4（主）+ 动画 WebP（备）+ 首帧 WebP 海报**，单段目标 ≤1.5MB。如果只能拿到 GIF，也能转，只是画质会受色带影响。成功和失败两段请把「一次性段」和「循环段」分成两个文件导出（`*_intro` / `*_loop`），便于前端衔接。

**一致性要求**（每条提示词都已写入）：
1. 以参考图为首帧和风格锚点：同一机位、同一崖壁与松树，人物在右侧三分之一，左侧留出云海空白。
2. 同一个人物：白衣宽袍、黑发高髻、长发与披帛随风飘动，盘坐，双手结印于腹前。
3. 画面内不出现任何文字、汉字、印章、水印或 UI 边框。

---

## 4. 提示词

> 用法：每次都把参考图一起发给 GPT，先贴「通用风格锚点」，再贴对应场景段。竖版只需把 `[RATIO]` 改为竖版说明。

### 4.0 通用风格锚点（每次必贴）

```text
Use the attached image as the exact first frame and style reference. Keep the SAME camera angle, SAME cliff edge, SAME twisted pine tree on the right, SAME character (young male cultivator, long black hair in a high topknot, flowing white-and-pale-grey hanfu robe with a long translucent sash, seated in lotus pose on the cliff, hands forming a seal in front of the abdomen) positioned in the right third of the frame, with the sea of clouds and misty karst peaks filling the left side as calm negative space.
Style: traditional Chinese ink-wash painting on warm rice paper (#F5F2EB tones), delicate fine linework, layered grey-black ink clouds, muted jade green (#2E7D6B) and antique gold (#B58938) energy accents, restrained cinnabar (#B83B32) only where specified. Cinematic, solemn, painterly, NOT 3D, NOT anime cel-shading, NOT photorealistic.
Animation: smooth hand-painted feel, 12 fps, no camera cuts, only subtle camera drift (max 2% push-in). Hair, sash, grass and mist move continuously with the wind.
Strictly NO text, NO Chinese characters, NO calligraphy, NO seals or stamps, NO logos, NO UI frames, NO watermarks, NO borders.
[RATIO]
```

`[RATIO]` 取值：
- 横版：`Output: 16:10 landscape, 1600x1000, character in the right third, left 45% kept as quiet cloud-sea negative space for UI text.`
- 竖版：`Output: 9:16 portrait, 900x1600. Recompose vertically: dark tribulation clouds fill the top 40% (kept darker and simple for white UI text), the cultivator and cliff sit in the 40%-70% band, mist and cliff rock in the bottom 30%.`

### 4.1 劫云压境 · 天雷滚滚（process，无缝循环）

```text
Scene: the heavenly tribulation is descending. Massive dark ink storm clouds churn and spiral slowly above the cliff, forming a vortex in the upper right sky. Inside the clouds, branching lightning flickers constantly in pale silver-white with faint jade-green edges. Once per loop, a thick main lightning bolt crashes straight down from the vortex onto the top of the cultivator's head, where a thin glowing jade-gold protective ring above his crown flares brightly, sends out a ripple of light and small sparks, then settles. Between strikes, smaller bolts strike the distant peaks on the left with soft distant flashes lighting the cloud sea.
The cultivator remains seated and steady, eyes looking up calmly, robe and hair whipping in strong wind; small pebbles and dry grass blades are lifted and blown across the cliff. Mist streams horizontally across the frame.
Mood: oppressive, majestic, tense but controlled. Overall palette stays ink grey and paper beige; lightning is the brightest element.
Loop: 3-4 seconds, the last frame must match the first frame perfectly for a seamless loop (clouds in continuous rotation, strike happens mid-loop).
```

### 4.2 渡劫成道（success）

**4.2a 一次性段（success_intro，约 3s）**
```text
Scene: the tribulation is overcome. Starting from the stormy state of the reference, one final lightning bolt strikes the protective ring above the cultivator — but instead of exploding, the lightning softens and turns into flowing threads of warm antique-gold and jade light that spiral down and are absorbed into his body. The dark storm clouds above split open in a wide circle, revealing a pale luminous sky; a soft column of warm golden light descends onto the cliff. The ink clouds recede and thin out into gentle wisps, the distant peaks become clearer. A faint, minimalist jade-green lotus-shaped light platform blooms beneath the cultivator. His expression turns serene, eyes gently closing, robe and sash slowing into a calm drift. Tiny golden light motes rise around him like floating embers. The pine tree on the right catches the warm light.
Palette shifts from ink grey to warm rice-paper beige with gold and jade highlights. Ends on a calm, radiant composition.
```

**4.2b 尾段循环（success_loop，约 2s，无缝）**
```text
Scene: continue exactly from the final calm radiant frame. The golden light column breathes very softly (brightness pulsing about 10%), golden light motes drift slowly upward, thin mist flows gently past the cliff, hair and sash sway lightly. No lightning. The last frame must match the first frame for a seamless loop.
```

### 4.3 渡劫受挫（fail）

**4.3a 一次性段（fail_intro，约 3s）**
```text
Scene: the tribulation fails. Starting from the stormy state of the reference, a final, much larger lightning bolt slams down. The jade-gold protective ring above the cultivator cracks and shatters into fragments that scatter like broken ink-wash shards and fade. The impact flash briefly whitens the frame, then the cultivator is forced out of his meditation pose: he slumps forward, one hand pressing on the cliff ground to hold himself up, head lowered, long hair falling across his face; a thin restrained trace of cinnabar-red (#B83B32) at the corner of his mouth (subtle, no gore). His robe is singed with faint grey scorch marks at the hem and sleeves. The rock beneath him cracks with thin glowing fissures that quickly cool to grey smoke. The dark clouds remain heavy and do not part; cold rain begins to fall in fine diagonal ink strokes.
Mood: somber, defeated but not dead — a setback, he is still breathing. Palette: cold desaturated ink greys with a faint blue tint, only tiny cinnabar accents.
```

**4.3b 尾段循环（fail_loop，约 2s，无缝）**
```text
Scene: continue exactly from the final defeated frame. Fine cold rain falls steadily in diagonal strokes, faint wisps of smoke rise from the cracked rock, a few dim cinnabar embers fade in and out on the singed robe hem, the dark clouds roll slowly with occasional faint distant lightning glow inside them (no bolts hitting the ground). The cultivator breathes slowly, shoulders rising and falling slightly. The last frame must match the first frame for a seamless loop.
```

### 4.4 若 GPT 难以保持人物一致的备用方案（分层）

如果三段动画里人物走样，可以改为分层生成，由前端合成：
1. **静态底图**（不动）：崖壁、松树、人物、云海。success、fail 各出一张静态姿态图。
2. **透明动态层**：只含劫云、雷电、金光、雨的 GIF/WebM，背景透明或纯黑。纯黑底时用 `mix-blend-mode: screen` 叠加。

提示词在 4.1–4.3 的基础上加一句：`Render ONLY the [storm clouds and lightning / golden light / rain] layer on a pure black background, no character, no cliff, no landscape.`

---

## 5. 验收要点（素材到位后接入时核对）

- 375×667、390×844、1280×720、1440×900 下人物不被裁切，文字区对比度 ≥ 4.5:1。
- 三段素材首帧与参考图机位一致，交叉淡入时没有明显跳动。
- 单段 WebM ≤1.5MB，首帧海报 ≤200KB；`prefers-reduced-motion` 下不播放视频。
- 浅色与深色主题下覆盖层可读（场景自身偏暗，结果卡片沿用现有 token）。

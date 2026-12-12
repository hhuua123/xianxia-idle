# 须弥渡独立美术资产制作记录

2026-12-10。工具：内置 image_gen。依据已经批准的三张设计图重新生成独立素材，未裁切设计图作为素材，未修改业务代码。保留原始 PNG；仅复制文件，无像素后处理。

## 视觉与透明度检查

逐项查看生成结果并对照参考图：暖宣纸、低饱和玉绿、古金细线；人物发髻和胡须完整，卷轴中部空白，上下轴杆完整；灵宠为完整战场全身，wolf/turtle/tiger 朝右，snake/ape/peng 朝左。背景不含人物、文字或 UI。

用 Pillow 只读检查图像模式、尺寸和 alpha。背景为 RGB 1536×1024；玉真子为 RGBA 1254×1254；卷轴和剑为 RGBA 1024×1536；六只灵宠均为 RGBA 1536×1024。九张透明素材均存在 alpha=0 区域，未烘焙纯色背景；水彩边缘保留半透明过渡。卷轴四角透明。剑的透明像素约 95.75%，画布两侧留白较多，接入时应按高度控制显示尺寸，避免固定窄宽度缩小整剑。小比例呈现仍需结合实际 UI 截图复核，不能以资产单图替代页面验收。

背景景物集中于中间水平区域，适合 cover 和约 55% 的纵向位置。背景宽高比与页面区域不同，需实际页面检查裁切。

## 原图与提示词

### header-landscape

- 输出：`apps/web/public/assets/sumeru/header-landscape.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/01-preparation-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-3eede9a1-3274-4aa3-a6d4-ec4b7547aaa5.png`
- transparent_background: `false`

```text
Production 2D asset for the approved Chinese Xianxia game interface 凡人修行路. The reference image is a strict style and shape reference, not a request to redraw the whole interface. Modern minimalist Chinese ink-wash (Guofeng) editorial illustration, warm rice-paper beige #F5F2EB, muted jade #2E7D6B, antique gold #B58938, crisp delicate linework, fine pale watercolor shading. Exactly match the supplied game's restrained, elegant antique visual style. NO text, NO Chinese characters, NO calligraphy, NO numbers, NO labels, NO watermark, NO UI screen. Recreate only the top-right ferry landscape from the reference as a wide landscape header background. Pale misty jade mountains behind a tranquil river, a slender wooden sailboat toward center-right, a Chinese open-sided pavilion with jade roof at far right and a low wooden pier, small antique-gold trees. The left half is mostly warm rice-paper empty space for text. Fine mountainous landscape fades gently into paper, barely any hard edges. Canvas wide landscape 1536x1024, actual scenery in the middle horizontal third so it can be used as a header with object-fit cover. No people, no elder, no dragons, no border. Light luminous paper, no dark corners.
```

### yuzhenzi

- 输出：`apps/web/public/assets/sumeru/yuzhenzi.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/01-preparation-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-cba4e1cf-e17b-4720-bb18-d5222e0ba00e.png`
- transparent_background: `true`

```text
Production 2D asset for the approved Chinese Xianxia game interface 凡人修行路. The reference image is a strict style and shape reference, not a request to redraw the whole interface. Modern minimalist Chinese ink-wash (Guofeng) editorial illustration, warm rice-paper beige #F5F2EB, muted jade #2E7D6B, antique gold #B58938, crisp delicate linework, fine pale watercolor shading. Exactly match the supplied game's restrained, elegant antique visual style. NO text, NO Chinese characters, NO calligraphy, NO numbers, NO labels, NO watermark, NO UI screen. Recreate and isolate only the white-haired Taoist elder 玉真子 shown near top-left of reference. Bust portrait facing three-quarter right, long narrow wise weathered face, long white moustache and elegant pointed white beard, flowing white hair pulled into topknot with plain antique pin, ivory robe underneath muted jade green lapels. Match his face, hair, silhouette and refined ink-line watercolor treatment closely. Portrait goes from top of head to mid chest, full topknot not cropped, gently fades at chest edge. Native transparent background with no paper rectangle, no landscape, no UI, no text. Centered with 8% margin, 1024x1024.
```

### settlement-scroll

- 输出：`apps/web/public/assets/sumeru/settlement-scroll.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/03-mobile-flow.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-5d553715-c592-49b5-a93e-33814e9d7e35.png`
- transparent_background: `true`

```text
Production 2D asset for the approved Chinese Xianxia game interface 凡人修行路. The reference image is a strict style and shape reference, not a request to redraw the whole interface. Modern minimalist Chinese ink-wash (Guofeng) editorial illustration, warm rice-paper beige #F5F2EB, muted jade #2E7D6B, antique gold #B58938, crisp delicate linework, fine pale watercolor shading. Exactly match the supplied game's restrained, elegant antique visual style. NO text, NO Chinese characters, NO calligraphy, NO numbers, NO labels, NO watermark, NO UI screen. Recreate only the complete tall blank hanging scroll panel on right side of reference, without ANY content: an ivory warm rice-paper rectangle, top and bottom horizontal ivory/gold carved cylindrical scroll rods, tiny ornate gold end caps and two small hanging corner tassels. Fine antique-gold leaf and flowing-cloud engraved patterns on the rods, a very fine double-line rectangular border inside paper. Front-on perfectly symmetrical 2D UI skin, vertical 2:3 ratio, flat and complete, small transparent exterior margin. Center paper area entirely blank, spacious and lightly fibrous, no mountains, no drawing, no titles, no talisman, no seals, no icons, no buttons. Native transparency around the outside of the complete scroll. 1024x1536.
```

### timing-sword

- 输出：`apps/web/public/assets/sumeru/timing-sword.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/03-mobile-flow.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-2aa7e5c8-3848-48f9-baa6-85f9eec2d01f.png`
- transparent_background: `true`

```text
Production 2D asset for the approved Chinese Xianxia game interface 凡人修行路. The reference image is a strict style and shape reference, not a request to redraw the whole interface. Modern minimalist Chinese ink-wash (Guofeng) editorial illustration, warm rice-paper beige #F5F2EB, muted jade #2E7D6B, antique gold #B58938, crisp delicate linework, fine pale watercolor shading. Exactly match the supplied game's restrained, elegant antique visual style. NO text, NO Chinese characters, NO calligraphy, NO numbers, NO labels, NO watermark, NO UI screen. Recreate ONLY the small vertical gold sword used as the moving timing cursor near bottom-center of reference. One very slender upright sword, pommel at top, tip pointing straight down. Tiny antique gold ring pommel, short golden grip, delicate symmetrical simple crossguard, very slim ivory/silver blade edged in antique gold, needle-like lower tip. Exact orthographic frontal game UI cursor, straight vertical, no perspective. Entire sword visible with clear margin. Native transparent background, absolutely NO glow, NO shadow, NO scenery, NO horizontal bar, NO extra objects. Portrait canvas 1024x1536, sword about 12% canvas width and 88% canvas height. Crisp detail remains legible downsampled to 20px wide.
```

### pet-wolf

- 输出：`apps/web/public/assets/sumeru/pet-wolf.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/02-battle-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-16677fb0-a7b5-450d-a00b-b9d50ea27a22.png`
- transparent_background: `true`

```text
Production battle sprite for approved Chinese Xianxia game. Reference is visual and character design authority. Recreate ONLY the requested spirit pet, not the interface or arena. Modern minimalist Chinese ink-wash Guofeng editorial illustration, warm ivory, muted jade green #2E7D6B and antique gold #B58938, crisp delicate linework, refined detailed pale watercolor shading. Native transparent background, no landscape, no ground, no ellipse, no shadow, no labels, no UI, no text, no watermark. Full complete uncropped animal including feet and tail, centered with 8% transparent margin, horizontally spacious 1536x1024. Must be a full-body battle creature, NOT a head portrait or cropped bust. The wolf on left side of reference, long white fur, dark jade mane and tail wisps, pale gray legs, lean muscular physique. Full body leaping horizontally toward RIGHT, open jaws, all four feet visible, tail flowing toward left. No projectile.
```

### pet-turtle

- 输出：`apps/web/public/assets/sumeru/pet-turtle.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/02-battle-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-09cc5276-4115-4c6f-bb4f-340a44ab6eee.png`
- transparent_background: `true`

```text
Production battle sprite for approved Chinese Xianxia game. Reference is visual and character design authority. Recreate ONLY the requested spirit pet, not the interface or arena. Modern minimalist Chinese ink-wash Guofeng editorial illustration, warm ivory, muted jade green #2E7D6B and antique gold #B58938, crisp delicate linework, refined detailed pale watercolor shading. Native transparent background, no landscape, no ground, no ellipse, no shadow, no labels, no UI, no text, no watermark. Full complete uncropped animal including feet and tail, centered with 8% transparent margin, horizontally spacious 1536x1024. Must be a full-body battle creature, NOT a head portrait or cropped bust. The turtle on lower-left of reference, massive jade-green segmented carapace with fine antique-gold edging and pale gray scaly legs, small wise head. Full body grounded walking posture facing RIGHT, all four feet and shell fully visible, same proportion as reference.
```

### pet-tiger

- 输出：`apps/web/public/assets/sumeru/pet-tiger.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/02-battle-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-b232b704-d480-4685-bc58-8e9a0382def5.png`
- transparent_background: `true`

```text
Production battle sprite for approved Chinese Xianxia game. Reference is visual and character design authority. Recreate ONLY the requested spirit pet, not the interface or arena. Modern minimalist Chinese ink-wash Guofeng editorial illustration, warm ivory, muted jade green #2E7D6B and antique gold #B58938, crisp delicate linework, refined detailed pale watercolor shading. Native transparent background, no landscape, no ground, no ellipse, no shadow, no labels, no UI, no text, no watermark. Full complete uncropped animal including feet and tail, centered with 8% transparent margin, horizontally spacious 1536x1024. Must be a full-body battle creature, NOT a head portrait or cropped bust. The white tiger on lower-left center of reference, elegant white/ivory body with fine dark brown-gold stripes, muscular limbs, long curved tail and pale golden mane. Full body standing in three-quarter rear-side view facing RIGHT and slightly inward, roaring face turned right, all paws visible, as reference.
```

### pet-snake

- 输出：`apps/web/public/assets/sumeru/pet-snake.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/02-battle-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-86470ec2-5343-4010-99e0-bf1a55d2b199.png`
- transparent_background: `true`

```text
Production battle sprite for approved Chinese Xianxia game. Reference is visual and character design authority. Recreate ONLY the requested spirit pet, not the interface or arena. Modern minimalist Chinese ink-wash Guofeng editorial illustration, warm ivory, muted jade green #2E7D6B and antique gold #B58938, crisp delicate linework, refined detailed pale watercolor shading. Native transparent background, no landscape, no ground, no ellipse, no shadow, no labels, no UI, no text, no watermark. Full complete uncropped animal including feet and tail, centered with 8% transparent margin, horizontally spacious 1536x1024. Must be a full-body battle creature, NOT a head portrait or cropped bust. The snake on lower-right center of reference, slender jade and pale gold scaled serpent with cream belly, long coiled body on ground, upper neck upright in S curve, small head facing LEFT, red forked tongue. Full body complete coiled tail and gold accents, match reference.
```

### pet-ape

- 输出：`apps/web/public/assets/sumeru/pet-ape.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/02-battle-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-cf8b2a29-d13f-4921-b987-17109a763ceb.png`
- transparent_background: `true`

```text
Production battle sprite for approved Chinese Xianxia game. Reference is visual and character design authority. Recreate ONLY the requested spirit pet, not the interface or arena. Modern minimalist Chinese ink-wash Guofeng editorial illustration, warm ivory, muted jade green #2E7D6B and antique gold #B58938, crisp delicate linework, refined detailed pale watercolor shading. Native transparent background, no landscape, no ground, no ellipse, no shadow, no labels, no UI, no text, no watermark. Full complete uncropped animal including feet and tail, centered with 8% transparent margin, horizontally spacious 1536x1024. Must be a full-body battle creature, NOT a head portrait or cropped bust. The ape at lower-right of reference, powerful brown-gray mountain ape with ivory beard and brows, muscular arms, flowing muted jade waist cloth, large wooden prayer beads around neck. Full body crouched standing stance facing LEFT, one knuckle low, all feet visible, exact reference character, no weapon.
```

### pet-peng

- 输出：`apps/web/public/assets/sumeru/pet-peng.png`
- 参考：`docs/design/2026-12-10-sumeru-suppression/02-battle-desktop.png`
- 生成源：`/Users/hhuua/.codex/generated_images/01a25f07-20f5-7340-9f64-cdb56944a94c/exec-406f9dc8-f348-4b9f-84fb-c4f7c8d48081.png`
- transparent_background: `true`

```text
Production battle sprite for approved Chinese Xianxia game. Reference is visual and character design authority. Recreate ONLY the requested spirit pet, not the interface or arena. Modern minimalist Chinese ink-wash Guofeng editorial illustration, warm ivory, muted jade green #2E7D6B and antique gold #B58938, crisp delicate linework, refined detailed pale watercolor shading. Native transparent background, no landscape, no ground, no ellipse, no shadow, no labels, no UI, no text, no watermark. Full complete uncropped animal including feet and tail, centered with 8% transparent margin, horizontally spacious 1536x1024. Must be a full-body battle creature, NOT a head portrait or cropped bust. The peng spirit bird at upper-right of reference, elegant cream-white head with golden crest and pointed beak, dark jade wings, golden feathers along underside and long pale tails. Full body flying facing LEFT, wings raised/upspread, feet tucked, complete tail and wing tips, match reference.
```


## 全部 18 项 WebP 格式转换

按主代理明确分工，使用 Pillow 仅做 WebP 编码：`quality=92, method=6`，不裁切、不缩放、不调整画面。WebP 为有损颜色压缩；alpha 已逐像素比较，与原 PNG 完全一致。公共目录现只保留 WebP，全部 18 张原 PNG 完整存档于 `docs/design/2026-12-10-sumeru-suppression/source-assets/`，复制后 SHA-256 一致；原生成目录不变。前文逐项 `.png` 输出路径现对应原图归档，运行时路径后缀改为 `.webp`。

总计：36,858,224 → 6,021,184 字节，减少 83.66%。尺寸逐项一致。

| 素材 | PNG 字节 | WebP 字节 | 尺寸 | Alpha 复核 |
| --- | ---: | ---: | --- | --- |
| arena.png → .webp | 2,388,203 | 267,960 | 1536×1024 | RGB，无 alpha |
| beast-hou.png → .webp | 2,816,636 | 561,710 | 1536×1024 | 逐像素一致；范围 (0, 253) |
| beast-jiao.png → .webp | 3,087,768 | 648,734 | 1536×1024 | 逐像素一致；范围 (0, 254) |
| button-jade.png → .webp | 1,251,492 | 140,476 | 2172×724 | 逐像素一致；范围 (0, 255) |
| header-landscape.png → .webp | 1,970,082 | 101,072 | 1536×1024 | RGB，无 alpha |
| pet-ape.png → .webp | 2,782,098 | 468,854 | 1536×1024 | 逐像素一致；范围 (0, 254) |
| pet-peng.png → .webp | 2,163,491 | 361,488 | 1536×1024 | 逐像素一致；范围 (0, 254) |
| pet-snake.png → .webp | 2,113,222 | 313,392 | 1536×1024 | 逐像素一致；范围 (0, 254) |
| pet-tiger.png → .webp | 2,452,464 | 409,146 | 1536×1024 | 逐像素一致；范围 (0, 254) |
| pet-turtle.png → .webp | 2,424,474 | 389,948 | 1536×1024 | 逐像素一致；范围 (0, 254) |
| pet-wolf.png → .webp | 1,973,123 | 310,834 | 1536×1024 | 逐像素一致；范围 (0, 253) |
| recruit-blue.png → .webp | 1,404,878 | 305,024 | 1254×1254 | 逐像素一致；范围 (0, 255) |
| recruit-cyan.png → .webp | 1,553,960 | 366,682 | 1254×1254 | 逐像素一致；范围 (0, 255) |
| recruit-gold.png → .webp | 1,555,275 | 346,124 | 1254×1254 | 逐像素一致；范围 (0, 255) |
| recruit-purple.png → .webp | 1,505,697 | 337,730 | 1254×1254 | 逐像素一致；范围 (0, 255) |
| settlement-scroll.png → .webp | 2,176,596 | 186,082 | 1024×1536 | 逐像素一致；范围 (0, 254) |
| timing-sword.png → .webp | 1,055,656 | 40,812 | 1024×1536 | 逐像素一致；范围 (0, 254) |
| yuzhenzi.png → .webp | 2,183,109 | 465,116 | 1254×1254 | 逐像素一致；范围 (0, 255) |

# 首页改版素材：单张提示词（B2 × 6、B4）

每条提示词**新开一个对话**，先上传指定底图或参考图，再粘贴提示词。一次只出一张图。

---

## B2-1 晨 · 横版 `scene_dawn.webp`

上传：`apps/web/public/assets/lobby/scene_day.webp`

```text
Edit the uploaded image. Output exactly ONE image, 1536x1024 landscape, same framing as the upload.

The mountain outlines and terrace must exactly trace the uploaded image. Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty areas and the overall composition stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: Early dawn. Cool pale blue-grey mist lies low between the peaks; a faint warm peach glow rises along the horizon behind the distant mountains; the terrace is softly lit from the low left; thin wisps of fog drift across the slopes. Overall still light and airy, paper beige showing through.

The light must look genuinely different (direction, color temperature, mist and shadows), not just a tinted copy of the original. Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

## B2-2 暮 · 横版 `scene_dusk.webp`

上传：`apps/web/public/assets/lobby/scene_day.webp`

```text
Edit the uploaded image. Output exactly ONE image, 1536x1024 landscape, same framing as the upload.

The mountain outlines and terrace must exactly trace the uploaded image. Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty areas and the overall composition stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: Dusk. The sky near the horizon turns warm muted amber with a faint low-saturation vermilion (#B83B32) blush; the mist glows soft gold; long soft shadows fall from the pines toward the right; the tall peak is rim-lit on its left edge. Keep it gentle and low-saturation, never orange-neon.

The light must look genuinely different (direction, color temperature, mist and shadows), not just a tinted copy of the original. Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

## B2-3 夜 · 横版 `scene_night.webp`

上传：`apps/web/public/assets/lobby/scene_day.webp`

```text
Edit the uploaded image. Output exactly ONE image, 1536x1024 landscape, same framing as the upload.

The mountain outlines and terrace must exactly trace the uploaded image. Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty areas and the overall composition stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: Deep night. The paper becomes an ink-dark blue-green (#16181A to #1F2326); a thin crescent moon hangs above and slightly left of the tall peak; cool silver moonlight falls from the upper left onto the terrace, the pine tips and the peak's edge, leaving the rest in deep ink; the mist is faintly luminous silver-grey; a few sparse faint stars. Shapes stay readable but overall brightness is low.

The light must look genuinely different (direction, color temperature, mist and shadows), not just a darkened copy of the original. Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

## B2-4 晨 · 竖版 `scene_dawn_portrait.webp`

上传：`apps/web/public/assets/lobby/scene_day_portrait.webp`

```text
Edit the uploaded image. Output exactly ONE image, 1024x1536 PORTRAIT (taller than wide), same framing as the upload. Do NOT output a landscape image.

The mountain outlines and terrace must exactly trace the uploaded image. Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty sky at the top and the overall composition stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: Early dawn. Cool pale blue-grey mist lies low between the peaks; a faint warm peach glow rises along the horizon behind the distant mountains; the terrace is softly lit from the low left; thin wisps of fog drift across the slopes. Overall still light and airy, paper beige showing through.

The light must look genuinely different (direction, color temperature, mist and shadows), not just a tinted copy of the original. Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

## B2-5 暮 · 竖版 `scene_dusk_portrait.webp`

上传：`apps/web/public/assets/lobby/scene_day_portrait.webp`

```text
Edit the uploaded image. Output exactly ONE image, 1024x1536 PORTRAIT (taller than wide), same framing as the upload. Do NOT output a landscape image.

The mountain outlines and terrace must exactly trace the uploaded image. Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty sky at the top and the overall composition stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: Dusk. The sky near the horizon turns warm muted amber with a faint low-saturation vermilion (#B83B32) blush; the mist glows soft gold; long soft shadows fall from the pines toward the right; the tall peak is rim-lit on its left edge. Keep it gentle and low-saturation, never orange-neon.

The light must look genuinely different (direction, color temperature, mist and shadows), not just a tinted copy of the original. Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

## B2-6 夜 · 竖版 `scene_night_portrait.webp`

上传：`apps/web/public/assets/lobby/scene_day_portrait.webp`

```text
Edit the uploaded image. Output exactly ONE image, 1024x1536 PORTRAIT (taller than wide), same framing as the upload. Do NOT output a landscape image.

The mountain outlines and terrace must exactly trace the uploaded image. Keep EVERYTHING in the same place: every mountain outline, the terrace, the slopes, the pines, the empty sky at the top and the overall composition stay pixel-aligned with the original. Do not add, remove or move any shape.

Only change the lighting and atmosphere to: Deep night. The paper becomes an ink-dark blue-green (#16181A to #1F2326); a thin crescent moon hangs above and slightly left of the tall peak; cool silver moonlight falls from the upper left onto the terrace, the pine tips and the peak's edge, leaving the rest in deep ink; the mist is faintly luminous silver-grey; a few sparse faint stars. Shapes stay readable but overall brightness is low.

The light must look genuinely different (direction, color temperature, mist and shadows), not just a darkened copy of the original. Keep the modern minimalist Chinese ink-wash style and the paper texture. Strictly NO architecture, NO people, NO text, NO characters, NO seal stamps, NO watermarks.
```

B2 验收要点：和对应的白天图叠在一起来回切换，山形和平台不跳动；夜景要有被月光照亮的面，不能只是整张调暗。

---

## B4 未解锁云雾 `veil_mist.webp`

上传：任意一张已通过的物件图（例如 `apps/web/public/assets/lobby/prop_cave.webp`）作为风格参考。

```text
Generate exactly ONE single image, 1536x1024, fully transparent background. Do NOT create a sheet or collage.

A thick, soft bank of drifting mist and clouds, roughly oval, filling about 75% of the canvas width. The entire central area is completely OPAQUE solid pale mist — nothing behind it could be seen through it. Only the outer edges break up into soft ink-wash cloud swirls and fade gradually to full transparency.

Color: pale warm white (#F5F2EB family) with very subtle cool grey-green shading in the folds of the clouds. Modern minimalist Chinese ink-wash style matching the uploaded reference, soft and calm.

Isolated on a fully transparent background, nothing else. Strictly NO mountains, NO objects, NO text, NO characters, NO seal stamps, NO watermarks.
```

B4 验收要点：盖在任意一件物件上，中心完全看不见下面的东西。

---

## 不用 GPT 的两项

- **B6 另外 5 个境界的抠图**：在访达里打开 `apps/web/public/assets/realm/`，同时选中 `realm_body`、`realm_qi`、`realm_foundation`、`realm_jindan`、`realm_yuanying` 五张，右键 → 快速操作 → 移除背景。生成的 PNG 直接交给我，我负责转码、检查边缘。
- **R2 凡人抠图修边**：按 `homepage-redesign-art-rework-prompts.md` 的 R2 步骤用 Photoshop 修。

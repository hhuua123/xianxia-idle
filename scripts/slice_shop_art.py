"""Slice the approved empty merchant plate into layout-owned UI parts.
Usage: python3 scripts/slice_shop_art.py
All coordinates refer to the 1672x941 reference, never runtime UI positions.
"""
from pathlib import Path
from PIL import Image, ImageDraw
root = Path(__file__).resolve().parents[1]
source = Image.open(root / 'docs/alchemy-shop-game-design/background-plate-v2.png').convert('RGBA')
parts = {
 'cabinet-frame': (155, 92, 1050, 800),
 'nameplate': (249, 373, 467, 467),
 'tab-paper': (473, 14, 680, 78),
 'tab-jade': (702, 14, 911, 78),
 'realm-paper': (40, 205, 151, 281),
 'realm-jade': (39, 301, 153, 371),
 'purchase': (1181, 654, 1517, 731),
 'pedestal': (1122, 460, 1341, 548),
 'counter': (325, 805, 985, 845),
}
# Trace each small prop's outer silhouette; remove the original scene behind it.
# Points are normalized to the crop. Supersampling keeps gold edges smooth.
silhouettes = {
 'tab-paper': [(0,.45),(.025,.36),(.025,.22),(.07,.14),(.08,.04),(.88,.04),(.91,.09),(.94,.21),(.96,.38),(1,.45),(1,.55),(.96,.64),(.94,.81),(.9,.96),(.08,.96),(.04,.86),(.025,.67),(0,.56)],
 'tab-jade': [(0,.44),(.03,.35),(.035,.23),(.08,.09),(.13,.02),(.87,.02),(.92,.09),(.96,.24),(.97,.36),(1,.46),(1,.56),(.97,.66),(.95,.8),(.9,.97),(.1,.97),(.05,.85),(.03,.67),(0,.56)],
 'realm-paper': [(.08,.02),(.91,.02),(.94,.08),(.98,.12),(.98,.87),(.93,.92),(.91,.98),(.08,.98),(.05,.93),(0,.88),(0,.13),(.05,.08)],
 'realm-jade': [(0,.43),(.04,.32),(.04,.12),(.12,.03),(.87,.03),(.94,.12),(.94,.33),(1,.45),(1,.55),(.94,.67),(.94,.88),(.86,.98),(.12,.98),(.04,.9),(.04,.66),(0,.55)],
 'nameplate': [(.02,.1),(.08,.06),(.1,.01),(.9,.01),(.94,.05),(.99,.12),(.99,.87),(.94,.93),(.91,.99),(.1,.99),(.06,.94),(.01,.88),(.01,.15)],
 'purchase': [(0,.45),(.02,.3),(.06,.22),(.07,.13),(.12,.05),(.87,.05),(.93,.13),(.94,.22),(.98,.33),(1,.46),(1,.58),(.97,.72),(.93,.79),(.91,.91),(.86,.98),(.13,.98),(.08,.91),(.06,.8),(.02,.73),(0,.59)],
 'pedestal': [(0,.34),(.04,.2),(.14,.1),(.3,.03),(.65,.01),(.85,.09),(.96,.2),(1,.35),(1,.57),(.97,.68),(.88,.76),(.7,.82),(.3,.82),(.1,.73),(.02,.62)],
}
for name, box in parts.items():
 target = root / 'apps/web/public/assets/shop' / (name + '.webp')
 part = source.crop(box)
 if name in silhouettes:
  w, h = part.size
  mask = Image.new('L', (w*4, h*4))
  ImageDraw.Draw(mask).polygon([(round(x*w*4),round(y*h*4)) for x,y in silhouettes[name]], fill=255)
  part.putalpha(mask.resize((w,h),Image.Resampling.LANCZOS))
 part.save(target, quality=85)
 print(name, target.stat().st_size)

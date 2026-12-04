/** Presentation only: original xianxia lore, never probabilities or settlement rules. */
export const TRIBULATION_ROUND_MS = 2000;
export const TRIBULATION_CHARGE_MS = 1200;
// Count from the final committed bolt render, so an early receipt cannot hide it.
export const TRIBULATION_REVEAL_DELAY_MS = 800;
export const TRIBULATION_RECEIPT_WAIT_MS = 8000;

export const TRIBULATION_VERSES = [
  { ordinal: '一', name: '叩玄初雷', theme: '叩开玄关',
    lore: '清雷初响，叩问周身玄关。收拢散逸灵息，令一念不乱，方能迎住仙途上的第一声天问。' },
  { ordinal: '二', name: '洗髓青雷', theme: '涤净尘滓',
    lore: '青霆循经脉而行，如春水洗尽沉沙。旧日浊气随雷散去，唯有澄明灵息，能在丹田深处生根。' },
  { ordinal: '三', name: '淬骨罡雷', theme: '锻就道基',
    lore: '罡雷透骨，百骸如入洪炉。守住气海的一点清明，使筋骨承住灵机，凡躯亦可立下问道之基。' },
  { ordinal: '四', name: '照心赤雷', theme: '明照本心',
    lore: '赤光照见心底未平之念，旧憾与执妄皆无处藏身。不逐幻象，不避本心，雷火之中自有明灯。' },
  { ordinal: '五', name: '破妄紫雷', theme: '斩断虚妄',
    lore: '紫电裂空，万般幻境随之而起。荣华与恐惧不过过眼烟云，唯将道心持定，才能看清前路真形。' },
  { ordinal: '六', name: '归元真雷', theme: '神气归一',
    lore: '六道雷声汇作一线，周身神气复归本元。将纷杂所悟收于一息，使心与气相合，再叩更深天关。' },
  { ordinal: '七', name: '太虚寂雷', theme: '照见虚静',
    lore: '雷至太虚，天地骤然无声。放下形骸与得失，在万籁俱寂处守住真我，不令一缕元神迷失归途。' },
  { ordinal: '八', name: '阴阳劫雷', theme: '调和两仪',
    lore: '阴霆阳电交错而落，生灭之机在一息间轮转。以柔承刚，以静驭动，令相争的两仪重归和合。' },
  { ordinal: '九', name: '九霄问道雷', theme: '九霄问道',
    lore: '九霄雷意尽集此身，过往修行皆在此刻作答。不问天命是否垂青，只以一颗道心，迎向云后新天。' },
] as const;

export const tribulationBeatTimes = (count: number) =>
  Array.from({ length: count }, (_, i) => i * TRIBULATION_ROUND_MS + TRIBULATION_CHARGE_MS);
export const tribulationDurationMs = (count: number) => count * TRIBULATION_ROUND_MS;

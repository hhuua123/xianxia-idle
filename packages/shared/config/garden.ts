export const HOUR = 3600000;
export const GARDEN = {
  stages: ['foundation', 'jindan', 'yuanying', 'huashen'],
  names: ['筑基', '金丹', '元婴', '化神'],
  normal: [3, 5, 8, 12],
  immortal: [0, 1, 2, 3],
  bathCaps: [20, 25, 30, 40],
  openStones: [200, 500, 1200, 2500],
  openMaterials: [2, 3, 4, 5],
  fertilizer: 25,
  seedPrice: 1800,
  fruitLife: 30,
  lifeLimit: 5,
  growthYears: [0, 100, 1000, 3000, 5000, 10000],
  grades: ['幼苗', '百年', '千年', '三千年', '五千年', '万年'],
  yearsPerHour: 2,
  feedYears: [12, 100, 450, 1200, 3000],
  switchHours: 24,
  batchLimit: 20,
  beastMeatSaved: 4,
  fruitIncense: 2,
  bloodWisps: 3,
} as const;
export const crops = {
  lingzhi: {
    name: '凝露芝',
    hours: 2,
    grass: 4,
    essence: 0,
    source: '地母石附赠',
    desc: '青芝绒盖上，朝露整日不散。',
  },
  sunflower: {
    name: '赤阳花',
    hours: 4,
    grass: 0,
    essence: 1,
    source: '地母石附赠',
    desc: '花心似一捧燃而不尽的炉火。',
  },
  ginseng: {
    name: '洗髓灵参',
    hours: 8,
    grass: 4,
    essence: 1,
    source: '云游归来一次',
    desc: '细白参须中流着温润的玉浆。',
  },
  ancient: {
    name: '百年灵芝',
    hours: 24,
    grass: 8,
    essence: 2,
    source: '击败紫霄古栈首领',
    desc: '层层芝纹，藏着古栈百年风露。',
  },
  violet: {
    name: '紫玉灵芝',
    hours: 12,
    grass: 6,
    essence: 1,
    source: '山庄药种',
    desc: '如意形的芝盖泛着紫玉光泽。',
  },
  sage: {
    name: '凝神香草',
    hours: 12,
    grass: 4,
    essence: 1,
    source: '山庄药种',
    desc: '银叶微卷，清芬如松雪。',
  },
  wind: {
    name: '风灵草',
    hours: 6,
    grass: 4,
    essence: 0,
    source: '山庄药种',
    desc: '细叶如羽，无风时也会轻轻摇动。',
  },
  blood: {
    name: '血玉龙葵',
    hours: 24,
    grass: 0,
    essence: 2,
    source: '山庄药种',
    desc: '龙鳞状的叶脉间结着朱红浆果。',
  },
  lotus: {
    name: '天心莲',
    hours: 48,
    grass: 10,
    essence: 2,
    source: '金丹仙田',
    desc: '花有重瓣，莲心含一缕雷光。',
  },
  nine: {
    name: '九叶玄参',
    hours: 72,
    grass: 12,
    essence: 3,
    source: '金丹仙田',
    desc: '玄参九叶环生，根似金虬。',
  },
} as const;
export type Herb = keyof typeof crops;
export const gardenGoods = {
  teaLeaf: { name: '悟道茶叶', desc: '叶面有细如游丝的道纹。' },
  lifeFruit: { name: '青木长生果', desc: '果肉青碧，蕴有长青生机。' },
  fireSeed: { name: '玄火莲子', desc: '红衣金心，含有不熄的火元。' },
  qiFruit: { name: '聚灵果', desc: '果中有一团回旋的灵雾。' },
  dragonFruit: { name: '龙血果', desc: '暗红果实，凝聚龙藤精华。' },
} as const;
export type Fruit = keyof typeof gardenGoods;
export const baths = {
  jade: {
    name: '玉髓浴',
    stat: 'health',
    label: '生命',
    gain: [100, 400, 1200, 3600],
    cost: { ginseng: 1, lingzhi: 2 },
  },
  tiger: {
    name: '龙虎浴',
    stat: 'attack',
    label: '攻击',
    gain: [10, 40, 120, 360],
    cost: { sunflower: 2, blood: 1 },
  },
  gold: {
    name: '金刚浴',
    stat: 'physicalResist',
    label: '物抗',
    gain: [0.03, 0.04, 0.05, 0.06],
    cost: { violet: 1 },
    iron: 1,
  },
  arcane: {
    name: '玄灵浴',
    stat: 'magicResist',
    label: '法抗',
    gain: [0.03, 0.04, 0.05, 0.06],
    cost: { violet: 1, sage: 1 },
  },
  windBath: {
    name: '神行浴',
    stat: 'speed',
    label: '速度',
    gain: [0.02, 0.03, 0.04, 0.05],
    cost: { wind: 2, ginseng: 1 },
  },
  mind: {
    name: '凝神浴',
    stat: 'spirit',
    label: '神识',
    gain: [0.5, 1, 1.5, 2],
    cost: { sage: 1, sunflower: 1 },
  },
} as const;
export type Bath = keyof typeof baths;
export const blends = {
  focus: {
    name: '清心香',
    desc: '一线白烟，山林清气入怀。',
    cost: { lingzhi: 2, sage: 1 },
    hours: 8,
    bonus: 10,
    effect: '修为获取 +10%',
  },
  gather: {
    name: '聚灵香',
    desc: '灵雾沿香足盘旋如带。',
    cost: { wind: 1, lingzhi: 2 },
    hours: 8,
    bonus: 15,
    effect: '聚灵阵产量 +15%',
  },
  thought: {
    name: '凝神香',
    desc: '冷冽木香中有一丝兰意。',
    cost: { sage: 2 },
    hours: 8,
    bonus: 25,
    effect: '秘法修炼速度 +25%',
  },
  craft: {
    name: '百炼香',
    desc: '赤金花粉和着木屑，烟气温热。',
    cost: { sunflower: 2, violet: 1 },
    hours: 8,
    bonus: 20,
    effect: '炼丹、炼器耗时 −20%',
  },
  heaven: {
    name: '天机香',
    desc: '香灰落下，隐约成星斗之形。',
    cost: { lotus: 1, sage: 1 },
    hours: 0,
    bonus: 3,
    effect: '下次渡劫成功率 +3 个百分点',
  },
  tea: {
    name: '悟道茶',
    desc: '茶汤澄明，盏底浮现一轮清月。',
    cost: { teaLeaf: 1 },
    hours: 12,
    bonus: 50,
    effect: '秘法修炼速度 +50%',
  },
} as const;
export type Blend = keyof typeof blends;
export const trees = {
  wisdom: {
    name: '悟道古茶树',
    effect: '秘法修炼速度',
    bonus: [1, 3, 6, 10, 15, 20],
    hours: 168,
    fruit: 'teaLeaf',
    source: '初选或云游归来',
    desc: '苍枝虬曲，常年生着翠色新芽。',
  },
  life: {
    name: '青木长生树',
    effect: '生命上限',
    bonus: [1, 2, 3, 4, 5, 6],
    hours: 360,
    fruit: 'lifeFruit',
    source: '初选或商盟购种',
    desc: '青木不凋，枝叶间自有四时。',
  },
  flame: {
    name: '九幽玄火莲',
    effect: '额外成丹概率',
    bonus: [2, 5, 9, 14, 20, 30],
    hours: 48,
    fruit: 'fireSeed',
    source: '商盟购种',
    desc: '九重火瓣扎根寒泉，昼夜不熄。',
  },
  origin: {
    name: '太初聚灵树',
    effect: '聚灵阵产量',
    bonus: [2, 4, 6, 9, 12, 15],
    hours: 48,
    fruit: 'qiFruit',
    source: '初选或商盟购种',
    desc: '云气漫过树冠，青果悬于枝头。',
  },
  vine: {
    name: '龙血神藤',
    effect: '出战灵兽生命、攻击',
    bonus: [2, 4, 6, 9, 12, 15],
    hours: 72,
    fruit: 'dragonFruit',
    source: '接待洞府来客赠种',
    desc: '藤蔓盘曲如卧龙，岁久鳞纹渐深。',
  },
} as const;
export type Tree = keyof typeof trees;
export const goods = { ...crops, ...gardenGoods, ...blends };
export type GardenGood = keyof typeof goods;
export type GardenCost = Partial<Record<GardenGood, number>>;
export const immortalHerbs: Herb[] = ['lotus', 'nine'];
export const firstTrees: Tree[] = ['wisdom', 'life', 'origin'];
export const saleTrees: Tree[] = ['life', 'flame', 'origin'];
export const cropTime = (id: Herb) => crops[id].hours * HOUR;
export const treeLevel = (age: number) => GARDEN.growthYears.filter((n) => age >= n).length - 1;
export const treeAgeMs = (age: number) => (age * HOUR) / GARDEN.yearsPerHour;
export const treeMax = treeAgeMs(GARDEN.growthYears[5]);

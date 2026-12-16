// Rows in the vault are indexed by resource, then by material age.
export const puppetRules = {
  renameCost: 2000,
  drawing: { itemId:'puppet_blueprint', step: 100, name: '傀儡设计图', description: '一卷描绘九处榫卯和引灵纹路的机关图谱。' },
  mold: { each: 50, name: '营造傀儡模具', description: '玄木为骨，玄铁作枢，九处机关尚未合拢。' },
  formed: '以玄木和精铁铸成的机关人，胸中嵌着一枚空灵枢。',
  awakened: '灵兽寄神于木甲之中，能营建洞府，也能随主人征战。',
  // The order is also the permanent casting order, starting at slot 1.
  seats: [
    { id: 'foundation', realm: '筑基', name: '一号' },
    { id: 'jindan', realm: '金丹', name: '二号' },
    { id: 'yuanying', realm: '元婴', name: '三号' },
    { id: 'huashen', realm: '化神', name: '四号' },
  ],
  buildSlots: 4,
  parts: ['左手', '头部', '右手', '臂甲', '身躯', '躯甲', '左腿', '腿甲', '右腿'],
  descriptions: [
    '掌心刻有定木纹，五指可轻巧开合。',
    '眉心的玉镜能映出四方灵机。',
    '铜指以细小的齿轮相连，握力沉稳。',
    '层叠的甲片护住双臂的机轴。',
    '以整段玄木雕成，内藏引灵中枢。',
    '胸前覆着环绕灵枢的玄铁鳞片。',
    '足底的定山钉使步伐稳健。',
    '弧形铁片环扣在膝枢两侧。',
    '玄木长筋蓄势如弓，落足轻捷。',
  ],
  grades: [
    { level: 1, name: '绿色', realm: '筑基', material: 0, breakthrough: null },
    { level: 10, name: '蓝色', realm: '金丹', material: 0, breakthrough: 1 },
    { level: 20, name: '紫色', realm: '元婴', material: 0, breakthrough: 2 },
    { level: 30, name: '金色', realm: '化神', material: 1, breakthrough: 3 },
  ],
  finalParts: { level: 40, material: 2 },
  breakthroughUnits: 5,
  // 按本境界内九件最低等级取对应的角色属性。筑基从 1 级开始，后续境界从整十级开始。
  periods: [
    { name: '初期', start: 0, layers: [1, 3, 5, 7, 10] },
    { name: '中期', start: 5, layers: [1, 4, 7, 10] },
    { name: '后期', start: 9, layers: [1, 10] },
  ],
  foundationLayers: [1, 4, 7, 10],
  // 化神锚点按元婴圆满十层的 2.82 倍计算。
  excessGradeBp: 1000,
  huashen: {
    health: 1900966.832462,
    attack: 228116.019895,
    spirit: 428.25829,
    qiRecovery: 19.706457,
    physicalResist: 39.854618,
    magicResist: 39.854618,
    crit: 5,
    accuracy: 90,
    critResist: 2,
    evade: 4,
    speed: 101.651658,
  },
  ages: ['百年', '千年', '三千年', '五千年', '万年'],
  ratio: 10,
  resources: [
    {
      id: 'food',
      name: '灵粮',
      product: '灵谷',
      base: 100,
      weight: 2,
      description: [
        '谷粒圆润，带着清淡的稻香。',
        '谷壳金黄，断面凝着一线灵光。',
        '穗尖泛红，颗颗饱含温润灵气。',
        '金穗低垂，谷心结出细碎晶砂。',
        '稻穗如鎏金，谷中自生一缕霞光。',
      ],
    },
    {
      id: 'wood',
      name: '灵木',
      product: '玄木',
      base: 100,
      weight: 2,
      description: [
        '木质紧密，隐约可见青色年轮。',
        '木心坚韧，纹理犹如细密水波。',
        '木髓凝碧，切面浮着层层云纹。',
        '枝节如玉，木香经年不散。',
        '木心纹路盘旋如龙，蕴有古树生机。',
      ],
    },
    {
      id: 'iron',
      name: '玄铁',
      product: '玄铁',
      base: 50,
      weight: 1,
      description: [
        '色泽乌青，质地比凡铁沉实。',
        '铁脉如银丝，寒意透骨。',
        '晶面深蓝，内里似有星芒流转。',
        '铁胎凝成棱晶，轻叩有钟磬之声。',
        '铁心深处闪着细密的金色星屑。',
      ],
    },
    {
      id: 'herb',
      name: '灵草',
      product: '灵草',
      base: 50,
      weight: 1,
      description: [
        '叶尖含露，散发清苦药香。',
        '叶脉透亮，根须凝着碧色灵露。',
        '叶缘泛紫，花蕊间常有灵雾萦绕。',
        '一茎分出数重玉叶，香气清冽。',
        '叶色如翡翠，花心一滴露珠终年不落。',
      ],
    },
  ],
} as const;

export function puppetCapacity(realm: string) {
  return puppetRules.seats.findIndex((seat) => seat.id === realm) + 1;
}

export function puppetPartTarget(grade: number) {
  return puppetRules.grades[grade] ?? puppetRules.finalParts;
}

export function puppetStage(grade: number, parts: readonly number[]) {
  const rank = puppetRules.grades[grade - 1];
  const lowest = Math.min(...parts, puppetPartTarget(grade).level);
  const offset = lowest - (grade === 1 ? 0 : rank.level);
  const periodIndex = puppetRules.periods.reduce((index, period, i) => offset >= period.start ? i : index, 0);
  const period = puppetRules.periods[periodIndex];
  const layer = grade === 1 && periodIndex === 0
    ? puppetRules.foundationLayers[offset - 1]
    : period.layers[offset - period.start];
  return {lowest, periodIndex, layer, name: rank.realm + period.name};
}

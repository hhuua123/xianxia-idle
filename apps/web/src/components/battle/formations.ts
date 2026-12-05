/** 星罗阵阵位：每侧 1–6 人。坐标为头像中心在本方阵区内的百分比。
 * desk：桌面我方在左、面朝右；phone：手机我方在下、面朝上。敌方沿交锋轴镜像。 */
export interface Formation {
  desk: readonly (readonly [number, number])[];
  phone: readonly (readonly [number, number])[];
  links: readonly (readonly [number, number])[];
}
export const FORMATIONS: Record<1 | 2 | 3 | 4 | 5 | 6, Formation> = {
  1: { desk: [[57, 51]], phone: [[50, 50]], links: [] },
  2: { desk: [[64, 32], [35, 70]], phone: [[28, 47], [72, 55]], links: [[0, 1]] },
  3: { desk: [[71, 51], [31, 27], [31, 73]], phone: [[50, 28], [24, 68], [76, 68]], links: [[0, 1], [1, 2], [2, 0]] },
  4: { desk: [[77, 50], [48, 23], [19, 50], [48, 76]], phone: [[50, 27], [23, 50], [50, 72], [77, 50]], links: [[0, 1], [1, 2], [2, 3], [3, 0]] },
  5: {
    desk: [[73, 30], [29, 29], [48, 50], [27, 72], [72, 73]],
    phone: [[26, 30], [74, 30], [50, 50], [26, 70], [74, 70]],
    links: [[0, 1], [1, 3], [3, 4], [4, 0], [0, 2], [1, 2], [2, 3], [2, 4]],
  },
  6: {
    desk: [[77, 31], [50, 23], [19, 31], [19, 66], [50, 76], [77, 67]],
    phone: [[18, 26], [50, 24], [82, 26], [82, 71], [50, 73], [18, 71]],
    links: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 4], [1, 3]],
  },
};

export function formationFor(count: number, enemy: boolean) {
  const f = FORMATIONS[Math.min(6, Math.max(1, count)) as 1 | 2 | 3 | 4 | 5 | 6];
  return {
    desk: f.desk.map(([x, y]) => [enemy ? 100 - x : x, y] as const),
    phone: f.phone.map(([x, y]) => [x, enemy ? 100 - y : y] as const),
    links: f.links,
  };
}

/** 星点背景：确定性分布，避免每次渲染跳动。 */
export const STAR_DOTS = Array.from({ length: 75 }, (_, i) => ({
  x: ((i * 71 + 13) % 103 + 0.31 * ((i * 4) % 3)) % 100,
  y: ((i * 43 + 11) % 97 + 0.48 * ((i * 7) % 4)) % 100,
  alpha: 0.27 + (i % 5) * 0.13,
  size: i % 11 === 0 ? 2.7 : i % 3 === 0 ? 2 : 1.3,
  cross: i % 14 === 0,
}));

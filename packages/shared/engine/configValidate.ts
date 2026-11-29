/**
 * 配置运行时校验的共享工具（零 any：全部基于 unknown 收窄）。
 * realms / pills / spiritRoots / cave 四份 JSON 校验器共用同一套
 * 「必填、范围、整数、数组、深冻结」原语，保证校验行为一致。
 */

export type Fail = (message: string) => never;

/** 生成带文件定位的 fail-fast 抛错函数（返回 never，配合 if (bad) fail(...) 使用） */
export function makeFail(fileName: string): Fail {
  return (message: string): never => {
    throw new Error(`[shared/config] ${fileName} 校验失败：${message}`);
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function expectRecord(value: unknown, where: string, fail: Fail): Record<string, unknown> {
  if (!isRecord(value)) fail(`${where} 必须为对象`);
  return value;
}

export function expectArray(value: unknown, where: string, fail: Fail): unknown[] {
  if (Array.isArray(value) && value.length > 0) {
    return value;
  }
  fail(`${where} 必须为非空数组`);
}

export function expectNumber(value: unknown, where: string, fail: Fail): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${where} 必须为有限数值`);
  }
  return value;
}

export function expectPositiveNumber(value: unknown, where: string, fail: Fail): number {
  const num = expectNumber(value, where, fail);
  if (num <= 0) fail(`${where} 必须为正数`);
  return num;
}

export function expectUnitInterval(value: unknown, where: string, fail: Fail): number {
  const num = expectNumber(value, where, fail);
  if (num <= 0 || num > 1) fail(`${where} 必须在 (0, 1] 区间`);
  return num;
}

export function expectPositiveInt(value: unknown, where: string, fail: Fail): number {
  const num = expectNumber(value, where, fail);
  if (!Number.isInteger(num) || num <= 0) fail(`${where} 必须为正整数`);
  return num;
}

export function expectNonNegativeInt(value: unknown, where: string, fail: Fail): number {
  const num = expectNumber(value, where, fail);
  if (!Number.isInteger(num) || num < 0) fail(`${where} 必须为非负整数`);
  return num;
}

export function expectString(value: unknown, where: string, fail: Fail): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${where} 必须为非空字符串`);
  }
  return value;
}

/** 运行时深冻结：配置对象冻结后，任何原地修改都会在严格模式下抛 TypeError */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

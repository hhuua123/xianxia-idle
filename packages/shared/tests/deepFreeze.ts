/**
 * 测试辅助：深冻结任意输入对象（含嵌套数组与对象）。
 * 被测纯函数若试图原地修改冻结输入，将在严格模式下直接抛 TypeError，
 * 用于验证「所有引擎函数不修改输入状态」红线。
 */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

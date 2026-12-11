import { SECT_IDS } from '@xianxia/shared';

/** 宗门柜台选择只存在本次会话；切换账号时清空，避免带到另一个角色。 */
export const SECT_DESK_STORAGE_PREFIX = 'xianxia-sect-desk:';

export function clearSectDeskSelections() {
  try {
    for (const id of SECT_IDS) sessionStorage.removeItem(`${SECT_DESK_STORAGE_PREFIX}${id}`);
  } catch {
    // 会话偏好可选，存储不可用时忽略。
  }
}

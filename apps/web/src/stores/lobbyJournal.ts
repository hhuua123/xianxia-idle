/** 首页修行日志：仅存于内存，不写入存档、不进入同步队列。 */
import { create } from 'zustand';
import type { PlayerState } from '@xianxia/shared';
import {
  JOURNAL,
  ambientBucket,
  ambientLine,
  isDifferentSave,
  journalEvents,
  openingLine,
  type JournalLine,
} from '../lib/lobbyJournal';

export interface JournalEntry extends JournalLine {
  id: number;
}
interface JournalState {
  entries: JournalEntry[];
}
export const useLobbyJournal = create<JournalState>(() => ({ entries: [] }));

let nextId = 1;
function push(lines: JournalLine[], reset = false) {
  if (!lines.length && !reset) return;
  useLobbyJournal.setState((s) => ({
    entries: [...(reset ? [] : s.entries), ...lines.map((l) => ({ ...l, id: nextId++ }))].slice(
      -JOURNAL.maxEntries,
    ),
  }));
}

interface JournalSource {
  player: PlayerState;
  inventorySaveEpoch: number;
}

/** 订阅角色状态，把前后差异转成日志。返回取消订阅函数。 */
export function startLobbyJournal<T extends JournalSource>(store: {
  getState: () => T;
  subscribe: (listener: (state: T, prev: T) => void) => () => void;
}) {
  let { player: last, inventorySaveEpoch: epoch } = store.getState();
  let bucket = ambientBucket(last.age);
  push([openingLine(last)], true);
  return store.subscribe((state) => {
    const next = state.player;
    if (next === last) return;
    if (state.inventorySaveEpoch !== epoch || isDifferentSave(last, next)) {
      epoch = state.inventorySaveEpoch;
      last = next;
      bucket = ambientBucket(next.age);
      push([openingLine(next)], true);
      return;
    }
    const events = journalEvents(last, next);
    const nextBucket = ambientBucket(next.age);
    // 有事件时不再叠加环境句；长时间离线归来只记一次闭关，不补环境句。
    if (!events.length && nextBucket === bucket + 1) push([ambientLine(next, nextBucket)]);
    else push(events);
    bucket = nextBucket;
    last = next;
  });
}

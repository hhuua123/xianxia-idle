import { TRAVEL as C, emptyPuzzleRecords, puzzleRecordsSchema, type PuzzleRecords } from '@xianxia/shared';

/** 用时显示到十分之一秒：48.3 秒、2 分 05.0 秒。 */
export function puzzleTime(ms: number) {
  const tenths = Math.max(1, Math.round(ms / 100)), minutes = Math.floor(tenths / 600);
  const seconds = ((tenths % 600) / 10).toFixed(1);
  return minutes ? `${minutes} 分 ${seconds.padStart(4, '0')} 秒` : `${seconds} 秒`;
}

/** 选局时的一行纪录。 */
export function RecordLine({ records, game, tier }: { records?: PuzzleRecords; game: number; tier: number }) {
  const r = records ?? emptyPuzzleRecords(), best = r.best[game * 3 + tier];
  return <p className="ct-best">
    {C.tiers[tier]}最快 {best ? <b>{puzzleTime(best)}</b> : '暂无'}
    <span>最长连胜 <b>{r.topStreak[game]}</b></span>
    {game < 2 && <span>最高数字 {r.peak[game] ? <b>{r.peak[game]}</b> : '暂无'}</span>}
  </p>;
}

/** 正式游历的全部纪录。只有两种数字玩法开放高难，其余只列初识档。 */
export function RecordBoard({ records }: { records?: PuzzleRecords }) {
  const r = records ?? emptyPuzzleRecords();
  return <section className="ct-records" aria-label="小游戏纪录">
    <h3>小游戏纪录</h3>
    {C.games.map((game, i) => <div className="ct-record" key={game.name}>
      <strong>{game.name}</strong>
      <span>连胜 {r.streak[i]} · 最长 {r.topStreak[i]}{i < 2 && r.peak[i] > 0 && ` · 最高数字 ${r.peak[i]}`}</span>
      <p>{C.tiers.slice(0, i < 2 ? 3 : 1).map((tier, k) => <span key={tier}>
        {tier} {r.best[i * 3 + k] ? <b>{puzzleTime(r.best[i * 3 + k])}</b> : '暂无'}
      </span>)}</p>
    </div>)}
    <small>时间为最快通关用时。练习的纪录另计，不列在此处。</small>
  </section>;
}

const key = (player: string) => 'travel:practice-records:' + player;
/** 练习纪录只存在本机，与正式纪录互不影响。 */
export function loadPracticeRecords(player: string): PuzzleRecords | undefined {
  try {
    const saved = puzzleRecordsSchema.safeParse(JSON.parse(localStorage.getItem(key(player)) ?? 'null'));
    return saved.success ? saved.data : undefined;
  } catch { return undefined; }
}
export function savePracticeRecords(player: string, records: PuzzleRecords) {
  try { localStorage.setItem(key(player), JSON.stringify(records)); }
  catch { /* 本机存储不可用时，本次打开期间仍会显示。 */ }
}

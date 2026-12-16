import type { PlayerState } from '../types/player';
import type { BattleSeed } from '../types/combat';
import type { ClientAction } from '../types/sync';
import { rejectAction, succeedAction } from './action';
import { clonePlayerState } from './state';
import { addItem, removeItem } from './inventory';
import { realmMeets } from './sect';
import { getRealmGradeById } from './realmGrade';
import { MIFA, mifaScrolls, mifaItem, mifaPrice } from './mifaRules';
import { mifaPuzzle } from './mifaPuzzle';
import { createEnemyUnit } from './battleFormations';
import { createPlayerTeam } from './stats';
import { runTeamBattle } from './combatEngine';
import { getRealmBaseAttributes } from './attributeConfig';
import { TRIAL_CONFIG } from './trialConfig';
type Command = Extract<
  Extract<ClientAction, { kind: 'world' }>['command'],
  { type: 'mifaBuy' | 'mifaStudy' | 'mifaGuard' | 'mifaSolve' | 'mifaLearn' }
>;
const ensure = (p: PlayerState) => (p.mifa ??= { active: null, books: [], gates: [], work: 0 });
export function mifaBlock(p: PlayerState, id: string, tier: number, learning = false) {
  const b = p.mifa?.books.find((x) => x.id === id);
  if (id === MIFA.lianshen.id) {
    const target = MIFA.lianshen.tiers[tier - 1];
    if (!target || tier !== (p.mifa?.lianshenTier ?? 0) + 1) return '该层已学或需先学前一层';
    const gate = getRealmGradeById(target.realm)!;
    const grade = getRealmGradeById(p.realm.realmId)?.grade ?? 0;
    if (!p.qiV2 || grade < gate.grade || (tier === 1 && grade === gate.grade && p.realm.periodIndex < 2))
      return tier === 1 ? '练气后期开放' : '需' + gate.realmLabel + '期';
    return !learning && p.inventory.some(i => i.itemId === mifaItem(id, tier)) ? '已在纳戒中' : '';
  }
  if (!p.qiV2 || !realmMeets(p, 'qi', 2)) return '练气后期开放';
  if (![1, 2].includes(tier) || tier !== (b?.tier ?? 0) + 1) return '该卷已学或尚未开放';
  if (!learning && p.inventory.some((e) => e.itemId === mifaItem(id, tier))) return '已在纳戒中';
  if (tier === 2 && (!realmMeets(p, 'yuanying') || b?.level !== 100)) return '需元婴期且一层满级';
  if (!learning && ['pine', 'lotus'].includes(id)) {
    if (!p.sect.currentSectId || (p.sect.rank ?? 0) < 1) return '需内门弟子';
    if (tier === 2 && p.trials.sectForbiddenFloor < 6) return '需通关六重试心';
  }
  return '';
}
export function mifaGuardStats(id: 'pine' | 'lotus', tier: number) {
  const base = getRealmBaseAttributes(tier === 1
    ? {realmId:'qi',periodIndex:2,layer:1}
    : {realmId:'yuanying',periodIndex:0,layer:1});
  return {...base, health: Math.round(base.health * MIFA.guard.healthBp[id][tier-1] / 10000),
    attack: base.attack * MIFA.guard.attackBp[tier-1] / 10000};
}
export function executeMifa(p: PlayerState, c: Command, seed: BattleSeed) {
  if (c.type === 'mifaStudy') {
    const next = clonePlayerState(p),
      m = next.mifa;
    if (!m || (c.id !== null && !m.books.some((b) => b.id === c.id && b.level < 100)))
      return rejectAction(p, 'mifa_locked');
    m.active = c.id;
    return succeedAction(next, { active: c.id });
  }
  const item =
    c.type === 'mifaLearn'
      ? p.inventory.find((i) => i.instanceId === c.instanceId)?.itemId
      : mifaItem(c.id, c.tier);
  const scroll = mifaScrolls.find((s) => s.id === item);
  if (!scroll) return rejectAction(p, 'mifa_locked');
  const { book, tier } = scroll,
    id = book.id;
  if (mifaBlock(p, id, tier, c.type === 'mifaLearn')) return rejectAction(p, 'mifa_locked');
  if (c.type === 'mifaLearn') {
    const result = removeItem(p, c.instanceId);
    if (!result.ok) return result;
    const m = ensure(result.nextState);
    if (id === MIFA.lianshen.id) {
      m.lianshenTier = tier;
      return succeedAction(result.nextState, { item });
    }
    m.books = m.books.filter((b) => b.id !== id);
    m.books.push({ id, tier, level: 1, xp: 0, ms: 0 });
    return succeedAction(result.nextState, { item });
  }
  if (c.type === 'mifaBuy') {
    const price = mifaPrice(id, tier);
    if (book.source !== '仙缘' || p.immortalFate < price) return rejectAction(p, 'mifa_locked');
    const result = addItem(p, scroll.id);
    if (!result.ok) return result;
    result.nextState.immortalFate -= price;
    return succeedAction(result.nextState, { item, price });
  }
  if (book.source !== '宗门') return rejectAction(p, 'mifa_locked');
  const cleared = p.mifa?.gates.includes(scroll.id);
  if (c.type === 'mifaGuard') {
    if (cleared) return rejectAction(p, 'mifa_locked');
    const pine = id === 'pine';
    const enemy = createEnemyUnit(
      {
        ...TRIAL_CONFIG.forbidden.floors[pine ? 0 : 1].enemy,
        stats: mifaGuardStats(c.id, tier),
        name: pine ? '负松真人·闻岳' : '听泉真人·涵真',
      },
      0,
      {
        kind: 'cultivator',
        portrait: '/assets/npc/npc_elder_' + (pine ? 'm4' : 'f2') + '.webp',
      },
    );
    const report = runTeamBattle({ allies: createPlayerTeam(p), enemies: [enemy] }, seed, [], {
      mifaGuard: pine ? 'pine' : 'lotus',
    });
    const next = clonePlayerState(p),
      won = report.winnerSide === 'ally';
    if (won) ensure(next).gates.push(scroll.id);
    return succeedAction(next, { report, won, reputation: 0, reward: { items: [], spiritStones: 0 } });
  }
  if (!cleared || !mifaPuzzle(id, tier, c.moves)?.won) return rejectAction(p, 'mifa_locked');
  const result = addItem(p, scroll.id);
  if (!result.ok) return result;
  return succeedAction(result.nextState, { item });
}

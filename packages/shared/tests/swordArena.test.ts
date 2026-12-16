import { describe, expect, it } from 'vitest';
import * as g from '../index';

const seed = { keyLow: 48, keyHigh: 91 };
const { stages, projections } = g.TRIAL_CONFIG.arena;
const micro = BigInt(g.CULTIVATION_MICROS_PER_POINT);
function hero() {
  const now = 1800000000000;
  const p = g.migrateQiEconomyV2(g.migrateCultivationRulesV2(
    g.migrateCultivationV3(g.createInitialPlayerState(), now), now), now, true);
  p.realm = { ...p.realm, realmId:'yuanying', periodIndex:3, layer:10 };
  p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  p.qiV2!.rootTested = true;
  return p;
}

describe('川国论剑', () => {
  it('元婴补战三境共十八场各结算一次，读档保留奖励进度且不补称号', () => {
    let p = hero();
    for (const [i, projection] of projections.entries()) {
      for (const stage of stages) {
        const command = { type:'arena', realmId:stage.realmId, sectId:projection.sectId } as const;
        const action = { kind:'world', command } as const;
        expect(g.clientActionSchema.safeParse(action).success).toBe(true);
        expect(g.clientActionSchema.safeParse({...action, command:{...command, title:stage.title}}).success).toBe(false);
        const before = JSON.stringify(p);
        const r = g.challengeSwordArena(p, projection.sectId, seed, stage.realmId);
        expect(r).toEqual(g.replayAction(p, action, seed));
        expect(r.detail?.won).toBe(true);
        expect(JSON.stringify(p)).toBe(before);
        const next = r.nextState;
        expect(next.reputation-p.reputation).toBe(stage.reputation);
        expect(next.resources.spiritStone-p.resources.spiritStone).toBe(g.unitsToMicros(stage.reward.spiritStones));
        for (const {itemId,quantity} of stage.reward.items)
          expect(g.countUnlockedItem(next,itemId)-g.countUnlockedItem(p,itemId)).toBe(quantity);
        expect(next.trials.arenaWins?.[stage.realmId]).toHaveLength(i+1);
        expect(next.unlockedTitleIds).not.toContain(stage.title);
        expect(r.detail?.title).toBeUndefined();
        expect(next.equippedTitleId).toBe('初入仙途');
        expect(g.replayAction(next,action,seed)).toMatchObject({ok:false,reason:'arena_first_win_claimed'});
        p = g.clonePlayerState(JSON.parse(JSON.stringify(next)));
        expect(g.validPlayerSaveState(p)).toBe(true);
      }
    }
  });

  it('筑基补完练气最后一派只取首胜，同境全胜才获称号，晋升后保留', () => {
    const p=hero();
    p.realm.realmId='foundation';
    p.realm.periodIndex=2;
    p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;
    const done=projections.slice(1).map(r=>r.sectId);
    p.trials.arenaWins={qi:done,foundation:[...done]};
    p.estate={...g.getEstate(p),puppet:{...g.getPuppet(p),drawing:'learned',units:[
      {grade:4,parts:Array(9).fill(40),duty:{kind:'battle'}}]}};
    const low=g.challengeSwordArena(p,projections[0].sectId,seed,'qi');
    expect(low.detail?.won).toBe(true);
    expect(low.detail?.reward).toEqual(stages[0].reward);
    expect(low.detail?.reputation).toBe(stages[0].reputation);
    expect(low.detail?.title).toBeUndefined();
    expect(g.equipTitle(low.nextState,stages[0].title).ok).toBe(false);
    expect(g.validPlayerSaveState(low.nextState)).toBe(true);
    const current=g.challengeSwordArena(low.nextState,projections[0].sectId,seed,'foundation');
    expect(current.detail?.title).toBe(stages[1].title);
    const promoted=current.nextState;
    promoted.realm.realmId='jindan';
    promoted.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
    expect(g.validPlayerSaveState(promoted)).toBe(true);
    expect(g.equipTitle(promoted,stages[1].title).ok).toBe(true);
  });

  it('不能越境、伪造战绩或在满包时领走最后一胜', () => {
    const p = hero();
    p.realm.realmId='qi';
    p.realm.periodIndex=0;
    expect(g.challengeSwordArena(p,'qingyun',seed,'foundation').reason).toBe('trial_realm_required');
    expect(g.challengeSwordArena(p,'qingyun',seed,'qi').detail?.won).toBe(false);
    p.trials.arenaWins={qi:['qingyun','qingyun']};
    expect(g.validEventState(p)).toBe(false);
    p.trials.arenaWins={qi:[...g.SECT_IDS]};
    expect(g.validEventState(p)).toBe(false);
    const q=hero();
    q.trials.arenaWins={qi:projections.slice(1).map(e=>e.sectId)};
    const full=g.addItem(q,'gift_sword',g.ITEM_CONFIG.limits.maxEntries-q.inventory.length-1).nextState;
    const last=g.challengeSwordArena(full,projections[0].sectId,seed,'qi');
    expect(last.reason).toBe('inventory_full');
    expect(last.nextState).toBe(full);
    expect(full.unlockedTitleIds).toEqual(['初入仙途']);
  });

  it.each(stages)('$title只加固定修为，浮动、断线分段和半轮换下不多计', stage => {
    const p=hero();
    p.trials.arenaWins={[stage.realmId]:[...g.SECT_IDS]};
    p.unlockedTitleIds.push(stage.title);
    const active=g.equipTitle(p,stage.title).nextState;
    expect(g.requiresImmediateSync({kind:'equipTitle',titleId:stage.title})).toBe(true);
    const bonus=BigInt(stage.perRound)*micro;
    const before=g.getCultivationProgress(p), after=g.getCultivationProgress(active);
    for (const field of ['minMicro','maxMicro'] as const)
      expect(BigInt(after.perRoundRange[field])-BigInt(before.perRoundRange[field])).toBe(bonus);
    expect(g.getCultivationRateSources(active).find(s=>s.id==='title')?.micro).toBe(String(bonus));
    const tick=(player:g.PlayerState,ms:number)=>g.applyCultivationTime(player,ms,ms,seed).nextState;
    const gain=(player:g.PlayerState)=>BigInt(player.cultivationV3!.ledger.naturalMicro);
    const baseline=gain(tick(p,5000));
    expect(gain(tick(active,5000))-baseline).toBe(bonus);
    const half=tick(active,2500);
    expect(g.validPlayerSaveState(half)).toBe(true);
    expect(gain(tick(half,2500))-baseline).toBe(bonus);
    expect(gain(tick(g.equipTitle(half,'初入仙途').nextState,2500))-baseline).toBe(bonus/2n);
    expect(gain(tick(active,3600000))-gain(tick(p,3600000))).toBe(720n*bonus);
  });
});

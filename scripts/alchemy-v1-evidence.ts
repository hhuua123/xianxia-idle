/** Offline deterministic evidence, never reads or writes a player's save. */
import * as g from '../packages/shared/index';
const rows=[];
for(const realm of ['qi','foundation','jindan'] as const)for(const pills of [0,4,10]){
 let wins=0,draws=0,rounds=0;let sample:unknown;
 for(let seed=0;seed<20;seed++){
  let p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),1),1));
  const cfg=g.getRealmConfig(realm);p.realm={realmId:realm,periodIndex:cfg.periodNames.length-1,layer:10,cultivationMicro:'0'};p.lifespan.base=cfg.baseLifespan;
  const plan=g.getTribulationPlan(p)!;p.realm.cultivationMicro=(BigInt(plan.costMicro)*2n).toString();p.cultivationV3!.ledger.openingMicro=p.realm.cultivationMicro;
  p=g.addItem(p,plan.demonPillId!,10).nextState;
  const r=g.attemptRealmBreakthrough(p,{authoritativeRoll:0,demonPillCount:pills,battleSeed:{keyLow:seed,keyHigh:55}});
  if(!r.ok||!r.detail||!('demonBattle' in r.detail)||!r.detail.demonBattle)throw new Error('missing battle');const b=r.detail.demonBattle;
  wins+=Number(b.winner==='player');draws+=Number(b.winner===null);rounds+=b.totalRounds;
  sample={node:p.realm.realmId+':'+p.realm.periodIndex+':'+p.realm.layer,skills:p.skills,equipment:p.equipmentSlots,roots:p.spiritRoots.stages,stats:g.computeCombatStats(p)};
 }
 rows.push({realm,pills,strength:120-5*pills,seeds:'keyLow=0..19,keyHigh=55',wins,draws,losses:20-wins-draws,meanRounds:rounds/20,fixture:sample});
}
console.log(JSON.stringify({alchemyVersion:g.ALCHEMY.version,scope:'180 real runBattle samples; default main technique, empty gear, no pets; not a complete PvE balance approval',rows},null,2));

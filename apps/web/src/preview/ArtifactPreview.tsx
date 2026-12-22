import { GameButton } from '../components/game/GameButton';
import { useState, useEffect, useRef } from 'react';
import {
  applyDailyStaminaReset,
  joinSect,
  migrateQiEconomyV2,
  migrateCultivationRulesV2,
  migrateCultivationV3,
  qiV2Array,
  createInitialPlayerState,
  addItem,
  ART,
  getRealmConfig,
  executeArtifact,
  advanceArtifactTime,
  executePetAction,
  createPetAction,
  petV3OwnerNode,
  PET_V3,
  freshForging,
  unitsToMicros,
  createPlayerCombatUnit,
  runBattle,
  clonePlayerState,
  createEnemyUnit,
  getRealmBaseAttributes,
  type BattleResult,
  type ArtifactIntent,
} from '@xianxia/shared';
import { ArtifactWorkshop } from '../components/neishi/ArtifactWorkshop';
import { BattleReportModal } from '../components/game/BattleReportModal';
import '../components/neishi/neishi.css';

function sandbox() {
  const now = 1800000000000;
  let p = migrateQiEconomyV2(
    migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(), now), now),
    now,
    true,
  );
  p.realm.realmId = 'yuanying';
  p.lifespan.base = getRealmConfig(p.realm.realmId).baseLifespan;
  p = applyDailyStaminaReset(joinSect(p, 'qingyun').nextState, 0);
  p.resources.spiritStone = unitsToMicros(900000);
  p.resources.iron = unitsToMicros(40000);
  p.spiritArrayLevel = 60;
  p.spiritQi = qiV2Array(60).capacity;
  p.forging = { ...freshForging(), apprenticed: true, rank: 2, manualRanks: [1, 2] };
  for (const id of [...ART.raw, ...ART.fuel]) p = addItem(p, id, 300).nextState;
  const starter = executePetAction(
    p,
    createPetAction(p, { type: 'starter', speciesId: 'wolf' }),
    {},
    { keyLow: 4, keyHigh: 9 },
  );
  if (!starter.ok) throw new Error(starter.reason);
  p = starter.nextState;
  const pet = p.pets!.owned[0];
  pet.bloodStage = 3;
  for (const grade of [2, 3])
    if (!p.pets!.codex.includes('wolf:' + grade)) p.pets!.codex.push('wolf:' + grade);
  pet.v3!.node = Math.min(petV3OwnerNode(p.realm), PET_V3.gradeCaps[2]);
  p.pets!.activePetId = pet.petId;
  p.sect.contribution = 12000;
  p.artifacts.trips = 20;
  return p;
}
const seed = () => {
  const [keyLow, keyHigh] = crypto.getRandomValues(new Uint32Array(2));
  return { keyLow, keyHigh };
};
export default function ArtifactPreview() {
  const [p, set] = useState(sandbox),
    time = useRef(1000);
  const [report, display] = useState<BattleResult | null>(null),
    [issue, warn] = useState('');
  function advance(ms: number) {
    time.current += ms;
    const day = Math.floor(time.current / 86400000);
    set((player) => {
      const next = advanceArtifactTime(clonePlayerState(player), ms);
      return day > next.stamina.lastResetDayKey ? applyDailyStaminaReset(next, day) : next;
    });
  }
  useEffect(() => {
    const id = window.setInterval(() => advance(1000), 1000);
    return () => clearInterval(id);
  }, []);
  function submit(serial: number, c: ArtifactIntent) {
    const result = executeArtifact(p, serial, c, seed(), time.current);
    warn(result.reason ?? '');
    set(result.nextState);
    return result.nextState;
  }
  function spar() {
    const base = getRealmBaseAttributes(p.realm);
    const enemy = createEnemyUnit(
      {
        name: '试法灵傀',
        stats: { ...base, attack: Math.round(base.attack * 0.6), health: base.health * 1.5 },
        activeSkillIds: ['cloud_strike'],
      },
      0,
      { kind: 'puppet', portrait: '/assets/artifacts/guardian.png' },
    );
    display(runBattle(createPlayerCombatUnit(p), enemy, seed()));
  }
  return (
    <main className="neishi-shell fb-trial">
      <header className="fb-top">
        <strong>法宝试炼 · 元婴</strong>
        <small>独立试玩，刷新重置</small>
        <div className="fb-row">
          <GameButton skin="secondary" onClick={() => advance(900000)}>
            快进一刻
          </GameButton>
          <GameButton skin="secondary" onClick={() => advance(86400000)}>
            快进一天
          </GameButton>
          <GameButton skin="secondary" onClick={spar}>
            演武试法
          </GameButton>
        </div>
      </header>
      {issue && <p role="alert">{issue}</p>}
      <ArtifactWorkshop trial={{ player: p, now: () => time.current, submit }} />
      <BattleReportModal report={report} onClose={() => display(null)} title="试法演武" />
    </main>
  );
}

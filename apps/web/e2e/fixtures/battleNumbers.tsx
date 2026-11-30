import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createDummyCombatUnit, runBattle, SKILL_CONFIG } from '@xianxia/shared';
import { BattleReportModal } from '../../src/components/game/BattleReportModal';
import { ArenaDiagnosis, ArenaStatus } from '../../src/components/gongfa/GongfaArena';
import '../../src/styles/game-theme.css';
import '../../src/pages/gongfa.css';

const left = createDummyCombatUnit(SKILL_CONFIG.dummies[0]);
const right = createDummyCombatUnit(SKILL_CONFIG.dummies[1]);
Object.assign(left, {
  id: 'player',
  name: '试阵修士',
  health: 1e12,
  spirit: 1e12,
  shield: 120_000,
  skills: [
    { skillId: 'jade_shield', level: 1 },
    { skillId: 'mountain_guard', level: 1 },
  ],
  companions: [{ id: 'jade_fox', level: 1, exp: 0, friendship: 0 }],
});
Object.assign(left.stats, {
  health: 1e12,
  spirit: 1e12,
  attack: 60_000,
  qiRecovery: 5e11,
  speed: 50,
  magicResist: 0,
  physicalResist: 0,
});
Object.assign(right, {
  name: '试阵木人',
  health: 1e12,
  spirit: 12_400,
  skills: [],
});
Object.assign(right.stats, {
  health: 1e12,
  spirit: 12_400,
  attack: 150_000_000,
  speed: 1,
  accuracy: 1000,
  crit: 0,
});
const report = runBattle(
  left,
  right,
  SKILL_CONFIG.battle.trainingSeed,
  [
    {
      id: 'large-values',
      onBeforeSkillCast: (_, actor, skill) => {
        if (actor.id !== left.id) return;
        skill.spiritCost = 5e11;
        skill.spiritRestore = 12_400;
      },
    },
  ],
  { recordCastDetails: true },
);
const first = report.logs[0];
const last = report.logs[report.logs.length - 1];
const hitIndex = report.logs.findIndex((log, index) =>
  index > 0 && log.player.health < report.logs[index - 1].player.health,
);
const hit = report.logs[hitIndex - 1].player.health - report.logs[hitIndex].player.health;

function Fixture() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>打开战报</button>
      <BattleReportModal report={open ? report : null} onClose={() => setOpen(false)} />
      <ArenaStatus name={first.player.name} unit={first.player} hit={hit} />
      <ArenaStatus name={first.enemy.name} unit={first.enemy} hit={0} />
      <ArenaDiagnosis battle={report} left={last.player} right={last.enemy} />
    </>
  );
}
createRoot(document.getElementById('fixture-root')!).render(<Fixture />);

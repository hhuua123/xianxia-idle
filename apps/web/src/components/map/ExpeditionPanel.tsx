import { ConfirmDialog } from '../game/ConfirmButton';
import { GameButton } from '../game/GameButton';
import {
  MAP_CONFIG,
  getExpeditionCheckpoint,
  getExpeditionCondition,
  getExpeditionGuardian,
  getExpeditionPaths,
  getExpeditionStep,
  getSecretEncounter,
  getSecretRealmConfig,
  isExpeditionChainDue,
  unitsToMicros,
  type ExpeditionPath,
  type PlayerState,
  type SecretRealmConfig,
} from '@xianxia/shared';
import { useState, type ReactNode } from 'react';
import { SealButton } from '../game/SealButton';
import type { MapCommand, MapFeedback } from '../../stores/gameStore';
import {ExpeditionRestart} from './ExpeditionRestart';
import './expedition.css';

const MAX = MAP_CONFIG.explorationMax;
/** 三段：外围、腹地、深处，以里程碑为界。 */
const STAGES = MAP_CONFIG.milestones.map((end, i, all) => ({
  name: ['外围', '腹地', '深处'][i],
  start: i ? all[i - 1] : 0,
  end,
  gate: end === MAX ? '守关' : '精英',
}));
const pct = (bp: number) => Math.floor(bp / 100);
/** 万分比转「几成」，如 5000 → 五成。 */
const share = (bp: number) => `${['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][Math.round(bp / 1000)] ?? ''}成`;

const PATHS: Record<ExpeditionPath, { glyph: string; name: string; risk: string; tone: 'fight' | 'peril' | 'calm' | 'luck'; yield: string }> = {
  stoneCreek: { name: '灵石涧', risk: '低险 · 必战', glyph: '石', tone: 'calm', yield: '战胜后获得灵石' },
  lostCache: { name: '遗宝窟', risk: '博弈 · 必战', glyph: '宝', tone: 'luck', yield: '胜后寻宝 · 或获三份宝藏' },
  mistMarsh: { name: '迷雾泽', risk: '博弈 · 必战', glyph: '雾', tone: 'luck', yield: '胜后采集 · 或获三份灵材' },
  sealedShrine: { name: '封灵祠', risk: '博弈 · 必战', glyph: '祠', tone: 'luck', yield: '胜后搜寻 · 或获三份遗物' },
  beastKing: { name: '兽王穴', risk: '高险', glyph: '王', tone: 'peril', yield: '三份掉落 · 妖材偏重' },
  swordArray: { name: '古剑阵', risk: '高险', glyph: '剑', tone: 'peril', yield: '三份掉落 · 装备偏重' },
  beastDen: { glyph: '兽', name: '妖兽巢', risk: '低险 · 必战', tone: 'fight', yield: '妖骨 妖丹 兽肉' },
  herbSlope: { glyph: '草', name: '灵草坡', risk: '低险 · 必战', tone: 'calm', yield: '战胜后采集灵草 精魄' },
  perilous: { glyph: '险', name: '险地', risk: '高险 · 强敌', tone: 'peril', yield: '收获加倍' },
  encounter: { glyph: '缘', name: '奇遇', risk: '无战', tone: 'luck', yield: '山中二选一' },
  rest: { glyph: '憩', name: '歇脚处', risk: '不推进', tone: 'calm', yield: `回复${share(MAP_CONFIG.expedition.restRecoverBp)}` },
};

const CHAIN_PATH = { ...PATHS.encounter, name: '奇遇·续', yield: '奇遇链下一节' };

/** 三段开荒进度：每段一格，宽度按步数，段末标出精英或守关。 */
export function ExpeditionTrack({ player, realmId }: { player: PlayerState; realmId: SecretRealmConfig['id'] }) {
  const progress = player.mapProgress.realms[realmId];
  const done = progress.bossDefeated ? MAX : progress.exploration;
  const current = STAGES.findIndex((s) => done < s.end || (s.end === MAX && !progress.bossDefeated));
  return (
    <div className="expedition-track" role="group" aria-label="三段开荒进度">
      <ol>
        {STAGES.map((stage, i) => {
          const state = progress.bossDefeated || i < current ? 'done' : i === current ? 'current' : 'ahead';
          const fill = Math.max(0, Math.min(1, (done - stage.start) / (stage.end - stage.start)));
          return (
            <li key={stage.name} className={`is-${state}`} style={{ flexGrow: stage.end - stage.start }}>
              <span className="expedition-track-bar" aria-hidden="true">
                <span style={{ width: `${(state === 'done' ? 1 : fill) * 100}%` }} />
              </span>
              <span className="expedition-track-gate" aria-hidden="true"><span>{stage.gate === '守关' ? '首' : '精'}</span></span>
              <span className="expedition-track-label">
                {stage.name}
                <small>{state === 'done' ? '已破' : `${Math.max(0, done - stage.start)}/${stage.end - stage.start}`}</small>
              </span>
            </li>
          );
        })}
      </ol>
      <span className="sr-only">{`开荒 ${done} / ${MAX}`}</span>
    </div>
  );
}

export function Meter({ label, bp, tone }: { label: string; bp: number; tone: 'blood' | 'qi' }) {
  return (
    <div className={`expedition-meter is-${tone}${bp < MAP_CONFIG.expedition.healthWarningBp ? ' is-low' : ''}`}>
      <span>{label}</span>
      <span className="expedition-meter-track" role="progressbar" aria-label={label}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct(bp)}>
        <span style={{ width: `${bp / 100}%` }} />
      </span>
      <strong>{pct(bp)}%</strong>
    </div>
  );
}

/** 开荒行动：状态、三选一路口或段末战、确认后重新开始本段。 */
export function ExpeditionActions({ player, realmId, disabled, busy, cost, onAction }: {
  player: PlayerState;
  realmId: SecretRealmConfig['id'];
  /** 精力、次数不足或奇遇待决时禁用前进。 */
  disabled: boolean;
  /** 回城不耗精力，只受进行中的请求限制。 */
  busy: boolean;
  cost: number;
  onAction: (command: MapCommand) => Promise<MapFeedback>;
}) {
  const step = getExpeditionStep(player, realmId);
  if (!step) return null;
  const paths = getExpeditionPaths(player, realmId),
    guardian = getExpeditionGuardian(player, realmId),
    condition = getExpeditionCondition(player, realmId),
    exploration = player.mapProgress.realms[realmId].exploration,
    checkpoint = getExpeditionCheckpoint(exploration),
    stage = STAGES.find((s) => step.step <= s.end) ?? STAGES[STAGES.length - 1],
    worn = condition.healthBp < MAP_CONFIG.expedition.healthWarningBp,
    chainDue = isExpeditionChainDue(player, realmId, step.step);
  return (
    <section className="expedition" aria-label="开荒">
      <header className="expedition-status">
        <p>
          <strong>第 {step.step} 步</strong>
          <span>{stage.name} · {guardian ? (guardian.kind === 'boss' ? '守关处' : '段末') : `距${stage.gate} ${stage.end - step.step} 步`}</span>
        </p>
        <Meter label="气血" bp={condition.healthBp} tone="blood" />
        <Meter label="灵力" bp={condition.spiritBp} tone="qi" />
      </header>
      {paths ? (
        <div className="expedition-paths" role="group" aria-label="择路">
          {paths.map((path, index) => {
            const meta = path === 'encounter' && chainDue ? CHAIN_PATH : PATHS[path];
            return (
              <GameButton skin="custom"
                key={`${path}-${index}`}
                type="button"
                className={`expedition-path is-${meta.tone}`}
                disabled={disabled}
                aria-label={`选择${meta.name}`}
                onClick={() => onAction({ type: 'explore', realmId, path: index })}
              >
                <span className="expedition-path-glyph" aria-hidden="true">{meta.glyph}</span>
                <span className="expedition-path-name">{meta.name}</span>
                <span className="expedition-path-risk">{meta.risk}</span>
                <span className="expedition-path-yield">{meta.yield}</span>
              </GameButton>
            );
          })}
        </div>
      ) : guardian && (
        <div className={`expedition-gate is-${guardian.kind}`}>
          <span className="expedition-gate-seal" aria-hidden="true">{guardian.kind === 'boss' ? '首' : '精'}</span>
          <div>
            <strong>{guardian.kind === 'boss' ? `守关 · ${guardian.leader.name}` : `段末精英 · ${guardian.leader.name}`}</strong>
            <p>
              {guardian.kind === 'boss'
                ? '携两名随从镇守此地，胜则开路，可一键历练。'
                : `领一名随从拦路，胜则进入${STAGES[STAGES.indexOf(stage) + 1]?.name ?? '下一段'}，气血灵力回满。`}
            </p>
            {worn && <p className="expedition-gate-warn">气血不足{share(MAP_CONFIG.expedition.healthWarningBp)}；可重新开始本段恢复状态，但本段进度需重打。</p>}
          </div>
          <SealButton
            variant="gold"
            disabled={disabled}
            onClick={() => onAction({ type: 'explore', realmId })}
          >
            {guardian.kind === 'boss' ? '挑战守关 Boss' : '迎战段末精英'} · {cost} 精力
          </SealButton>
        </div>
      )}
      {exploration > checkpoint && (
        <div className="expedition-retreat">
          <ExpeditionRestart player={player} realmId={realmId} busy={busy} onRestart={() => onAction({type: 'retreat', realmId})}/>
        </div>
      )}
    </section>
  );
}

/** 奇遇弹窗正文：奇遇链标出节次，代价型选项标出代价，付不起的选项禁用。 */
export function EncounterBody({ player, notice, onChoose }: {
  player: PlayerState;
  notice: ReactNode;
  onChoose: (index: number) => void;
}) {
  const [exit, setExit] = useState<{ id: string; index: number } | null>(null);
  const pending = player.mapProgress.pendingSecretEncounter;
  const found = pending && getSecretEncounter(pending.realmId, pending.encounterId);
  if (!found) return null;
  const { encounter, chainIndex } = found,
    chain = getSecretRealmConfig(pending.realmId)!.chain,
    hp = getExpeditionCondition(player, pending.realmId as SecretRealmConfig['id']).healthBp,
    stones = player.resources.spiritStone;
  return (
    <div className="space-y-4">
      {chainIndex !== undefined && (
        <p className="encounter-chain">
          <span className="encounter-chain-seal" aria-hidden="true">链</span>
          <span>奇遇链 · {chain.title}</span>
          <span className="encounter-chain-steps" role="img" aria-label={`第 ${chainIndex + 1} 节，共 ${chain.nodes.length} 节`}>
            {chain.nodes.map((n, i) => <i key={n.id} className={i < chainIndex ? 'is-done' : i === chainIndex ? 'is-current' : ''} />)}
          </span>
        </p>
      )}
      <p className="mud-flavor">{encounter.text}</p>

      {encounter.choices.map((choice, i) => {
        const hpCost = choice.cost?.healthBp ?? 0,
          stoneCost = choice.cost?.spiritStones ?? 0,
          short = hpCost && hp <= hpCost ? '气血不足' : unitsToMicros(stoneCost) > stones ? '灵石不足' : '';
        return (
          <SealButton key={choice.label} variant={choice.advance ? 'gold' : 'jade'} className="w-full encounter-choice"
            disabled={!!short} onClick={() => chainIndex !== undefined && !choice.advance
              ? setExit({ id: pending.encounterId, index: i }) : onChoose(i)}>
            {choice.label}
            {choice.advance && <small className="encounter-tag">{chainIndex === chain.nodes.length - 1 ? '圆满此链' : '续下一节'}</small>}
            {(hpCost || stoneCost) ? (
              <small className="encounter-cost">
                {hpCost ? `耗气血 ${pct(hpCost)}%` : `耗灵石 ${stoneCost}`}{short && ` · ${short}`}
              </small>
            ) : null}
          </SealButton>
        );
      })}
      {exit && exit.id === pending.encounterId && (
        <ConfirmDialog title="了结奇遇链" label="确认了结" risk="change" resetKey={exit.id}
          onCancel={() => setExit(null)} onConfirm={() => { setExit(null); onChoose(exit.index); }}>
          <p>选择「{encounter.choices[exit.index].label}」后，只结算本次选择。</p>
          <p><strong>「{chain.title}」将永久结束。</strong>无法再续此链或获得圆满奖励，已得奖励保留。</p>
        </ConfirmDialog>
      )}
      {chainIndex !== undefined && (
        <p className="encounter-chain-note">
          {chainIndex === chain.nodes.length - 1 ? '圆满后另得此链奖励：下一品入门装备一件及精魄、妖丹。' : '不续则此链就此了结，不再出现。'}
        </p>
      )}
    </div>
  );
}

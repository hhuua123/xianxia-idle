import { getItemConfig } from '@xianxia/shared';
import { GameButton } from '../game/GameButton';
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  MAP_CONFIG, RENOWN, countUnlockedItem, getExpeditionCondition, getExpeditionGuardian,
  getExpeditionPaths, getExpeditionStep, getRemainingRealmRuns, isExpeditionChainDue,
  type MapReward, type ExpeditionPath, type PlayerState, type SecretRealmConfig,
} from '@xianxia/shared';
import { ScrollModal, SealButton } from '../game';
import { ExpeditionTrack, Meter } from './ExpeditionPanel';
import {ExpeditionRestart} from './ExpeditionRestart';
import { syncClient } from '../../services/syncClient';
import type { MapCommand, MapFeedback } from '../../stores/gameStore';
import { ItemName } from '../game/RealmGrade';
import { formatGameNumber } from '../../utils/formatNumber';
import './expedition-modal.css';

const PATH: Record<ExpeditionPath, { name: string; risk: string; reward: string; glyph: string }> = {
  stoneCreek: { name: '灵石涧', risk: '低险 · 必战', glyph: '石', reward: '战胜后获得灵石' },
  lostCache: { name: '遗宝窟', risk: '博弈 · 必战', glyph: '宝', reward: '胜后寻宝 · 或获三份宝藏' },
  mistMarsh: { name: '迷雾泽', risk: '博弈 · 必战', glyph: '雾', reward: '胜后采集 · 或获三份灵材' },
  sealedShrine: { name: '封灵祠', risk: '博弈 · 必战', glyph: '祠', reward: '胜后搜寻 · 或获三份遗物' },
  beastKing: { name: '兽王穴', risk: '高险', glyph: '王', reward: '三份掉落 · 妖材偏重' },
  swordArray: { name: '古剑阵', risk: '高险', glyph: '剑', reward: '三份掉落 · 装备偏重' },
  beastDen: { name: '妖兽巢', risk: '低险 · 必战', reward: '妖骨 · 妖丹 · 兽肉', glyph: '兽' },
  herbSlope: { name: '灵草坡', risk: '低险 · 必战', reward: '战胜后采集灵草 · 精魄', glyph: '草' },
  perilous: { name: '险地', risk: '高险 · 强敌', reward: '收获加倍', glyph: '险' },
  encounter: { name: '奇遇', risk: '山中机缘', reward: '一念抉择，或有所得', glyph: '缘' },
  rest: { name: '歇脚处', risk: '调息 · 不推进', reward: `回复气血与灵力 ${MAP_CONFIG.expedition.restRecoverBp / 100}%`, glyph: '憩' },
};
const STAGE = ['外围', '腹地', '深处'];

/** 展示与操作只消费共享引擎；关窗不会撤退或推进任何一步。 */
export function ExpeditionModal({ cfg, player, onClose, onAction, notice, onEncounter, loot }: {
  cfg: SecretRealmConfig | null;
  player: PlayerState;
  onClose: () => void;
  onAction: (command: MapCommand) => Promise<MapFeedback>;
  notice: ReactNode;
  loot: MapReward;
  onEncounter: () => void;
}) {
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [lootOpen, setLootOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const inFlight = useRef(false);
  if (!cfg) return null;
  const id = cfg.id, progress = player.mapProgress.realms[id];
  const step = getExpeditionStep(player, id), paths = getExpeditionPaths(player, id);
  const guardian = getExpeditionGuardian(player, id), condition = getExpeditionCondition(player, id);
  const stageIndex = step ? MAP_CONFIG.milestones.findIndex(end => step.step <= end) : 2;
  const remaining = getRemainingRealmRuns(player, id);
  const pending = !!player.mapProgress.pendingSecretEncounter;
  const busy = working || (sync.busy && syncClient.hasBlockingWrite());
  const insufficient = player.stamina.current + player.stamina.reserve < MAP_CONFIG.exploreCost;
  const canAct = !busy && !pending && remaining > 0 && !insufficient;
  const chainDue = !!step && isExpeditionChainDue(player, id, step.step);
  const act = async (command: MapCommand) => {
    if (inFlight.current) return;
    inFlight.current = true; setWorking(true);
    try { await onAction(command); }
    finally { inFlight.current = false; setWorking(false); }
  };
  const reason = busy ? '行迹正在记入云籍…' : pending ? '机缘未决，且先作出抉择。'
    : remaining === 0 ? '今日历练已满，明日再续山行。' : insufficient ? '精力不足，暂且收束行迹。' : '';
  return (
    <ScrollModal scene open title={`${cfg.name} · 山中历练`} onClose={onClose} className="expedition-dialog" focusTitle>
      <div className="journey-scene" aria-hidden="true" />
      <div className="journey-frame" aria-hidden="true" />
      <GameButton skin="custom" className="journey-close" aria-label="收起历练" title="关闭弹窗，保留历练进度" onClick={onClose}>×</GameButton>
      <header className="journey-header">
        <div className="journey-brand">
          <span className="journey-eyebrow">行山问道 · 择路寻缘</span>
          <div className="journey-meters">
            <Meter label="气血" bp={condition.healthBp} tone="blood" />
            <Meter label="灵力" bp={condition.spiritBp} tone="qi" />
          </div>
        </div>
        <div className="journey-route">
          <h3>{cfg.name}<span>{step ? `第 ${step.step} 步 · ${STAGE[stageIndex]}` : '山路已通'}</span>
            {step && <small>{guardian ? '关隘当前' : `距${stageIndex === 2 ? '守关' : '精英'} ${MAP_CONFIG.milestones[stageIndex] - step.step} 步`}</small>}
          </h3>
          <ExpeditionTrack player={player} realmId={id} />
          <div className="journey-milestones">{MAP_CONFIG.milestones.map((m, i) => {
            const claimed = progress.claimedMilestones.includes(m);
            return <GameButton skin="custom" key={m} disabled={busy || claimed || progress.exploration < m || (i === 2 && !progress.bossDefeated)}
              aria-label={`领取${Math.round(m / MAP_CONFIG.explorationMax * 100)}%宝箱`}
              onClick={() => act({ type: 'chest', realmId: id, milestone: m })}>
              {m} {i === 2 ? '守关' : '精英'}<span>{claimed ? '已领' : progress.exploration >= m && (i !== 2 || progress.bossDefeated) ? '领宝箱' : '宝箱'}</span>
            </GameButton>;
          })}</div>
        </div>
      </header>
      <section className="journey-play" aria-label="开荒">
        {paths ? <div className="journey-choices" role="group" aria-label="择路">
          {paths.map((path, index) => {
            const meta = PATH[path], continuation = path === 'encounter' && chainDue;
            return <GameButton skin="custom" className={`journey-choice is-${path}`} key={`${path}-${index}`}
              aria-label={`选择${continuation ? '奇遇·续' : meta.name}`} disabled={!canAct}
              onClick={() => act({ type: 'explore', realmId: id, path: index })}>
              <span className="journey-choice-art" aria-hidden="true" />
              <strong>{continuation ? '奇遇·续' : meta.name}</strong>
              <span className="journey-choice-risk">{meta.risk}</span>
              <span className="journey-choice-yield">{continuation ? '故缘再逢，续上一程' : meta.reward}</span>
              <span className="journey-choice-cta">{path === 'rest' ? '在此调息' : path === 'encounter' ? '探此机缘' : '择此路'} <i aria-hidden="true">›</i></span>
            </GameButton>;
          })}
        </div> : <div className="journey-gate">
          <span className="journey-gate-seal">{progress.bossDefeated ? '通' : guardian?.kind === 'boss' ? '首' : '精'}</span>
          <h3>{progress.bossDefeated ? '此间山路，已尽入眼底' : `${guardian?.kind === 'boss' ? '守关' : '段末精英'} · ${guardian?.leader.name}`}</h3>
          <p>{progress.bossDefeated ? '三段已破，可返回舆图继续前行，或一键历练。' : guardian?.kind === 'boss' ? `首胜声望 +${RENOWN.bosses[cfg.order-1]}，气血与灵力回满。战败退回本段起点。` : '胜则开路，气血与灵力回满。战败退回本段起点。'}</p>
          {!progress.bossDefeated && condition.healthBp < MAP_CONFIG.expedition.healthWarningBp && <p className="journey-warning">气血未复；可重新开始本段恢复状态，但本段进度需重打。</p>}
          {guardian ? <SealButton variant="jade" disabled={!canAct} onClick={() => act({ type: 'explore', realmId: id })}>
            {guardian.kind === 'boss' ? '挑战守关 Boss' : '迎战段末精英'} · {MAP_CONFIG.exploreCost} 精力
          </SealButton> : <SealButton onClick={onClose}>返回山河舆图</SealButton>}
        </div>}
        <div className="journey-message" role="status">
          {reason || (progress.bossDefeated ? '山路已通，前程再启。' : paths?.includes('rest') ? '本段仅此一处可歇脚，错过便不再出现。' : '山风穿林，前路自有机缘。')}
          {pending && <SealButton onClick={onEncounter} disabled={busy}>继续机缘抉择</SealButton>}
        </div>
        <p className="journey-instruction">{step ? <>每次消耗 <b>{MAP_CONFIG.exploreCost}</b> 精力；前进须战斗或机缘，调息不推进</> : '三段关隘皆破，莫忘收取行囊中的宝箱。'}</p>
      </section>
      <footer className="journey-footer">
        <GameButton skin="custom" className="journey-loot-button" onClick={() => setLootOpen(true)}>本次收获 <span>灵石 +{formatGameNumber(loot.spiritStones)} · 藏物 {formatGameNumber(loot.items.reduce((n, i) => n + i.quantity, 0))} 件</span><b>查看 ›</b></GameButton>
        <div className="journey-resources">
          <span><i className="journey-resource-icon is-stamina" aria-hidden="true" />精力 <b>{player.stamina.current}/{player.stamina.dailyMax}</b></span>
          <span><img className="journey-resource-icon is-map-token" src={getItemConfig('map_token')!.icon} alt="" />扫荡令 <b>{countUnlockedItem(player, 'map_token')} 枚</b></span>
          <span><i className="journey-resource-icon is-daily" aria-hidden="true" />今日 <b>{MAP_CONFIG.dailyRunLimit - remaining}/{MAP_CONFIG.dailyRunLimit}</b></span>
        </div>
        {step && <div className="journey-return">
          <ExpeditionRestart player={player} realmId={id} busy={busy} onRestart={() => act({ type: 'retreat', realmId: id })}/>
        </div>}
      </footer>
      <ScrollModal open={lootOpen} title="本次历练 · 收获簿" onClose={() => setLootOpen(false)}>
        <p className="journey-loot-note">统计本次进入地图以来已到账的收获；离开地图后重新计数。</p>
        <p className="journey-loot-stones">灵石 <strong>+{formatGameNumber(loot.spiritStones)}</strong></p>
        {loot.items.length ? <ul className="journey-loot-items">{loot.items.map(item => <li key={item.itemId}><ItemName itemId={item.itemId} /><b>×{formatGameNumber(item.quantity)}</b></li>)}</ul> : <p>行囊尚空，山中机缘待寻。</p>}
      </ScrollModal>
    </ScrollModal>
  );
}

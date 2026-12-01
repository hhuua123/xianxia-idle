import { GameNumber } from '../components/game/GameNumber';
import {
  ArtifactPanel,
  CompanionPanel,
  DaoCodexPanel,
} from '../components/growth/PreservationPanels';
import { useState } from 'react';
import {
  computeCombatStats,
  scaleSkillDefinition,
  SKILL_CONFIG,
  SKILLS,
  SPIRIT_ELEMENTS,
  getRealmConfig,
  getItemConfig,
  getGearConfig,
  getSkillUpgradeCost,
  getSkillCapacity,
  getPassiveCapacityUsed,
  getOriginCultivationMultiplier,
  createPlayerCombatUnit,
  createDummyCombatUnit,
  runBattle,
  type EquipmentSlot,
  type BattleResult,
  type SkillDef,
} from '@xianxia/shared';
import { useGameStore, type SkillCommand } from '../stores/gameStore';
import {
  ScrollCard,
  SealButton,
  JadeProgressBar,
  SealBadge,
  ScrollModal,
  BattleReportModal,
  floatText,
} from '../components/game';
import { InventoryPage } from './InventoryPage';
import { fmtInt, lifespanRemainingRatio } from '../lib/format';
export function NeishiOverview({ skillsOnly = false }: { skillsOnly?: boolean }) {
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.skillAction),
    setView = useGameStore((s) => s.setNeishiView);
  const tab = useGameStore((s) => s.neishiPanel),
    setTab = useGameStore((s) => s.setNeishiPanel);
  const [slot, setSlot] = useState<EquipmentSlot | null>(null),
    [notice, setNotice] = useState(''),
    [report, setReport] = useState<BattleResult | null>(null);
  const stats = computeCombatStats(player),
    realm = getRealmConfig(player.realm.realmId),
    cap = player.lifespan.base + player.lifespan.bonusYears,
    capacity = getSkillCapacity(player),
    used = getPassiveCapacityUsed(player);
  const run = (cmd: SkillCommand) => {
    const r = act(cmd);
    setNotice(r.message);
    if (r.ok) floatText(r.message, 'jade');
    return r;
  };
  const active = player.skills.activeSkillIds;
  const move = (index: number, delta: number) => {
    const ids = [...active];
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    run({ type: 'order', ids });
  };
  const skillRow = (skill: SkillDef) => {
    const progress = player.skills.learned[skill.id],
      effect = scaleSkillDefinition(skill, player.skills.learned[skill.id].level),
      cost = getSkillUpgradeCost(player, skill.id);
    const selected =
      skill.track === 'origin'
        ? player.skills.originSkillId === skill.id
        : skill.track === 'passive'
          ? player.skills.passiveSkillIds.includes(skill.id)
          : active.includes(skill.id);
    return (
      <li key={skill.id} className="neishi-skill-row">
        <div>
          <div className="neishi-skill-name">
            <h3>{skill.name}</h3>
            <SealBadge variant={selected ? 'jade' : 'ink'}>
              {progress.level} / {SKILL_CONFIG.maxLevel} 重
            </SealBadge>
            {skill.sectId && <SealBadge variant="gold">宗门专属</SealBadge>}
          </div>
          <p className="sect-intro">{skill.description}</p>
          <p className="sect-meta">
            {skill.track === 'active'
              ? [
                  skill.kind,
                  `神识 ${effect.spiritCost}`,
                  effect.damageCoefficient
                    ? `伤害 ×${effect.damageCoefficient.toFixed(2)}`
                    : '',
                  effect.shieldCoefficient
                    ? `护盾 ×${effect.shieldCoefficient.toFixed(2)}攻击`
                    : '',
                  effect.spiritRestore ? `恢复 ${effect.spiritRestore.toFixed(1)} 神识` : '',
                  effect.buff ? SKILL_CONFIG.buffNames[effect.buff] : '',
                  effect.duration ? `持续 ${effect.duration} 回合` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : Object.entries(effect.statBonuses)
                  .map(
                    ([id, value]) =>
                      `${SKILL_CONFIG.statMeta.find((m) => m.id === id)?.name} +${value!.toFixed(1)}`,
                  )
                  .join(' · ')}
          </p>
        </div>
        <div className="neishi-row-actions">
          <SealButton
            variant={selected ? 'ink' : 'jade'}
            disabled={skill.track === 'active' && !selected && active.length >= capacity.active}
            onClick={() => {
              if (skill.track === 'origin')
                run({ type: 'origin', skillId: selected ? null : skill.id });
              else if (skill.track === 'passive') run({ type: 'passive', skillId: skill.id });
              else
                run({
                  type: 'order',
                  ids: selected
                    ? active.filter((id) => id !== skill.id)
                    : [...active, skill.id],
                });
            }}
            aria-label={`${selected ? '卸下' : '装配'}${skill.name}`}
          >
            {selected ? '卸下' : '装配'}
          </SealButton>
          <SealButton
            variant="gold"
            disabled={cost === null || player.spiritQi < cost}
            onClick={() => run({ type: 'upgrade', skillId: skill.id })}
            aria-label={`升重${skill.name}`}
          >
            {cost === null ? (
              '已臻九重'
            ) : (
              <>
                升重 · <GameNumber value={cost} suffix=" 灵气" />
              </>
            )}
          </SealButton>
        </div>
      </li>
    );
  };
  return (
    <div className="neishi-page space-y-5">
      {!skillsOnly && (
        <>
          <ScrollCard variant="jade" className="neishi-overview">
            <div className="neishi-identity">
              <div>
                <p>无名散修</p>
                <h1>
                  {realm.name} · {realm.periodNames[player.realm.periodIndex]}
                  {player.realm.layer}层
                </h1>
              </div>
              <div className="neishi-power">
                <span>综合战力</span>
                <strong>
                  <GameNumber value={stats.power} />
                </strong>
              </div>
            </div>
            <JadeProgressBar
              ratio={lifespanRemainingRatio(player.age, cap)}
              label="剩余寿元"
              valueText={`年龄 ${player.age.toFixed(1)}岁 · 寿元上限 ${fmtInt(cap)}岁`}
              variant="cinnabar"
            />
            <div className="neishi-affinities">
              {player.spiritRoots.affinity.map((id) => (
                <SealBadge variant="jade" key={id}>
                  先天{SPIRIT_ELEMENTS.find((e) => e.id === id)?.name}亲和
                </SealBadge>
              ))}
              {!player.spiritRoots.affinity.length && (
                <SealBadge variant="ink">灵根未测</SealBadge>
              )}
              {stats.decaying && (
                <SealBadge variant="cinnabar">
                  衰朽 · 属性 {SKILL_CONFIG.decayRate * 100}%
                </SealBadge>
              )}
            </div>
          </ScrollCard>
          <ScrollCard>
            <div className="neishi-stat-groups">
              {['基础四维', '攻防', '进阶'].map((group) => (
                <section key={group}>
                  <h2>{group}</h2>
                  <dl>
                    {SKILL_CONFIG.statMeta
                      .filter((s) => s.group === group)
                      .map((meta) => (
                        <div key={meta.id}>
                          <dt>{meta.name}</dt>
                          <dd>
                            {meta.percent ? (
                              `${stats[meta.id].toLocaleString('zh-CN', { maximumFractionDigits: 1 })}%`
                            ) : (
                              <GameNumber value={stats[meta.id]} />
                            )}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </section>
              ))}
            </div>
          </ScrollCard>
        </>
      )}
      <nav className="neishi-tabs" aria-label="内视功能">
        {(
          [
            { id: 'gear', name: '装备法宝' },
            { id: 'skills', name: '功法配招' },
            { id: 'companions', name: '灵兽道藏' },
            { id: 'training', name: '演武木人桩' },
          ] as const
        )
          .filter((t) => !skillsOnly || t.id === 'skills' || t.id === 'training')
          .map((t) => (
            <SealButton
              key={t.id}
              variant={tab === t.id ? 'jade' : 'ink'}
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              {t.name}
            </SealButton>
          ))}
      </nav>
      {notice && (
        <p role="status" className="sect-notice">
          {notice}
        </p>
      )}
      {tab === 'gear' && (
        <ScrollCard>
          <h2 className="sect-subtitle">六器归位</h2>
          <p className="sect-intro">穿戴只转移藏物，锁定标记保留。已穿戴装备不参与纳戒出售。</p>
          <div className="neishi-gear-grid">
            {SKILL_CONFIG.equipmentSlots.map((s) => {
              const gear = player.equipmentSlots[s.id],
                cfg = gear && getItemConfig(gear.itemId);
              return (
                <SealButton
                  key={s.id}
                  variant={gear ? 'jade' : 'ink'}
                  onClick={() => setSlot(s.id)}
                  aria-label={`管理${s.name}`}
                  className="neishi-gear-slot"
                >
                  <img src={cfg?.icon ?? s.icon} alt="" className={cfg ? undefined : 'dark:invert dark:opacity-50'} />
                  <span>{s.name}</span>
                  <strong style={cfg ? { color: `var(--quality-${cfg.quality})` } : undefined}>
                    {cfg ? `${cfg.name} +${gear!.enhanceLevel}` : '虚位以待'}
                  </strong>
                </SealButton>
              );
            })}
          </div>
        </ScrollCard>
      )}
      {tab === 'gear' && (
        <>
          <ArtifactPanel />
          <DaoCodexPanel />
        </>
      )}
      {tab === 'companions' && (
        <>
          <CompanionPanel />
          <DaoCodexPanel />
        </>
      )}
      {tab === 'skills' && (
        <>
          <ScrollCard variant="jade">
            <div className="neishi-skill-heading">
              <h2>识海与出战</h2>
              <SealBadge variant="gold">
                灵气储备 <GameNumber value={player.spiritQi} />
              </SealBadge>
            </div>
            <JadeProgressBar
              ratio={used / capacity.passive}
              label="识海容量"
              valueText={`${used}/${capacity.passive}`}
            />
            <p className="sect-intro">
              出战 {active.length}/{capacity.active} 槽 · 主修修炼效率 ×
              {getOriginCultivationMultiplier(player)}
              。每次行动轮到一槽，神识不足时普攻，下一次行动继续下一槽。
            </p>
            <ol className="neishi-order">
              {active.map((id, i) => (
                <li key={id}>
                  <span className="neishi-order-index">{i + 1}</span>
                  <strong>{getSkillConfigName(id)}</strong>
                  <div>
                    <SealButton
                      variant="ink"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      aria-label={`上移${getSkillConfigName(id)}`}
                    >
                      上移
                    </SealButton>
                    <SealButton
                      variant="ink"
                      disabled={i === active.length - 1}
                      onClick={() => move(i, 1)}
                      aria-label={`下移${getSkillConfigName(id)}`}
                    >
                      下移
                    </SealButton>
                  </div>
                </li>
              ))}
            </ol>
            {!active.length && (
              <p className="sect-intro">尚未编排招式，演武将全程使用普攻。</p>
            )}
            <SealButton
              variant="ink"
              onClick={() => {
                setView('inventory');
                useGameStore.getState().setActiveTab('bag');
              }}
            >
              前往纳戒研习秘籍
            </SealButton>
          </ScrollCard>
          {(
            [
              { track: 'origin', name: '本源心法 · 一念主修' },
              { track: 'active', name: '出战招式 · 依序流转' },
              { track: 'passive', name: '识海秘法 · 常驻加持' },
            ] as const
          ).map((t) => (
            <ScrollCard key={t.track} variant={t.track === 'origin' ? 'gold' : 'default'}>
              <h2 className="sect-subtitle">{t.name}</h2>
              <ul className="neishi-skills">
                {SKILLS.filter((s) => s.track === t.track && player.skills.learned[s.id]).map(
                  skillRow,
                )}
              </ul>
              {!SKILLS.some((s) => s.track === t.track && player.skills.learned[s.id]) && (
                <p className="sect-intro">尚无所学，可在宗门藏书阁兑换秘籍，于纳戒研习。</p>
              )}
            </ScrollCard>
          ))}
        </>
      )}
      {tab === 'training' && (
        <ScrollCard variant="gold">
          <h2 className="sect-subtitle">木人无言，招式自见</h2>
          <p className="sect-intro">
            依当前属性与配招演武。神识与生命每场重置，不消耗资源，不获得奖励。
          </p>
          <div className="neishi-training">
            {SKILL_CONFIG.dummies.map((dummy) => (
              <div key={dummy.id}>
                <h3>{dummy.name}</h3>
                <p className="sect-meta">
                  生命 <GameNumber value={dummy.stats.health} /> · 攻击{' '}
                  <GameNumber value={dummy.stats.attack} /> · 神识 {dummy.stats.spirit}
                </p>
                <SealButton
                  variant="gold"
                  onClick={() =>
                    setReport(
                      runBattle(
                        createPlayerCombatUnit(player),
                        createDummyCombatUnit(dummy),
                        SKILL_CONFIG.battle.trainingSeed,
                      ),
                    )
                  }
                >
                  挑战{dummy.name}
                </SealButton>
              </div>
            ))}
          </div>
        </ScrollCard>
      )}
      <ScrollModal
        open={slot !== null}
        title={`${SKILL_CONFIG.equipmentSlots.find((s) => s.id === slot)?.name ?? '装备'} · 换装`}
        onClose={() => setSlot(null)}
      >
        {slot && (
          <div className="space-y-4">
            <p className="sect-intro">
              当前：
              {player.equipmentSlots[slot]
                ? getItemConfig(player.equipmentSlots[slot]!.itemId)?.name
                : '未穿戴'}
            </p>
            <SealButton
              variant="ink"
              disabled={!player.equipmentSlots[slot]}
              onClick={() => run({ type: 'unequip', slot })}
            >
              卸下当前装备
            </SealButton>
            <ul className="neishi-equip-options">
              {player.inventory
                .filter((i) => getGearConfig(i.itemId)?.slot === slot)
                .map((i) => (
                  <li key={i.instanceId}>
                    <span className="neishi-equip-item">
                      <img src={getItemConfig(i.itemId)?.icon} alt="" />
                      {getItemConfig(i.itemId)?.name}
                      {i.locked ? ' · 已锁定' : ''}
                    </span>
                    <SealButton
                      variant="jade"
                      aria-label={`穿戴${getItemConfig(i.itemId)?.name}`}
                      onClick={() => {
                        if (run({ type: 'gear', instanceId: i.instanceId }).ok) setSlot(null);
                      }}
                    >
                      穿戴
                    </SealButton>
                  </li>
                ))}
            </ul>
            {!player.inventory.some((i) => getGearConfig(i.itemId)?.slot === slot) && (
              <p className="sect-intro">纳戒中暂无此部位装备，可前往宗门坊市购置。</p>
            )}
          </div>
        )}
      </ScrollModal>
      <BattleReportModal
        report={report}
        title="演武战报"
        settlementNote="木人演武不消耗资源，不结算奖励。"
        onClose={() => setReport(null)}
      />
    </div>
  );
}
function getSkillConfigName(id: string) {
  return SKILLS.find((s) => s.id === id)!.name;
}
export function NeishiPage() {
  const view = useGameStore((s) => s.neishiView),
    setView = useGameStore((s) => s.setNeishiView);
  return (
    <>
      <nav className="game-subnav" aria-label="内视与纳戒">
        {(
          [
            { id: 'overview', name: '内视' },
            { id: 'inventory', name: '纳戒' },
          ] as const
        ).map((t) => (
          <SealButton
            key={t.id}
            variant={view === t.id ? 'jade' : 'ink'}
            aria-pressed={view === t.id}
            onClick={() => setView(t.id)}
          >
            {t.name}
          </SealButton>
        ))}
      </nav>
      {view === 'inventory' ? <InventoryPage /> : <NeishiOverview />}
    </>
  );
}

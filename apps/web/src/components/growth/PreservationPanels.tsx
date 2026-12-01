import { GameNumber } from '../game/GameNumber';
import { fmtMultiplier } from '../../lib/format';
import { formatGameNumber } from '../../utils/formatNumber';
import { useState } from 'react';
import {
  CRAFTING_CONFIG,
  SKILL_CONFIG,
  SECT_RANKS,
  SKILLS,
  getPillCraftPlan,
  getMaterialAmount,
  getEquipmentEnhancePlan,
  equipGearWithInherit,
  getGearConfig,
  getItemConfig,
  getCompanionDef,
  hasSectWorkshop,
  realmMeets,
  resourceUnits,
  getRealmConfig,
  type PlayerState,
} from '@xianxia/shared';
import { useGameStore, type GrowthCommand } from '../../stores/gameStore';
import {
  ScrollCard,
  SealButton,
  SealBadge,
  JadeProgressBar,
  ScrollModal,
  floatText,
} from '../game';
function useGrowthFeedback() {
  const act = useGameStore((s) => s.growthAction),
    [notice, setNotice] = useState('');
  return {
    notice,
    run: (command: GrowthCommand) => {
      const result = act(command);
      setNotice(result.message);
      if (result.ok)
        floatText(
          result.message,
          result.failed ? 'cinnabar' : result.patterned ? 'gold' : 'jade',
        );
      return result;
    },
  };
}
function Notice({ text }: { text: string }) {
  return text ? (
    <p role="status" className="sect-notice">
      {text}
    </p>
  ) : null;
}
function statText(b: Record<string, number | undefined>, factor = 1) {
  return Object.entries(b)
    .map(
      ([id, n]) =>
        `${SKILL_CONFIG.statMeta.find((s) => s.id === id)?.name} +${(n! * factor).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`,
    )
    .join(' · ');
}
export function PillWorkshop() {
  const p = useGameStore((s) => s.player),
    [recipeId, setRecipe] = useState(CRAFTING_CONFIG.recipes[0].id),
    [fire, setFire] = useState(true),
    { notice, run } = useGrowthFeedback();
  const plan = getPillCraftPlan(p, recipeId, fire)!;
  return (
    <ScrollCard variant="gold">
      <h2 className="sect-subtitle">炼丹房</h2>
      <p className="sect-intro">
        以灵草养丹，以地火凝纹。丹纹效果为普通丹的{' '}
        {fmtMultiplier(
          CRAFTING_CONFIG.patternedNumerator / CRAFTING_CONFIG.patternedDenominator,
        )}{' '}
        倍；失败亦会消耗本炉材料。
      </p>
      <div className="growth-recipe-list" role="group" aria-label="选择丹方">
        {CRAFTING_CONFIG.recipes.map((r) => (
          <SealButton
            key={r.id}
            variant={r.id === recipeId ? 'jade' : 'ink'}
            aria-pressed={r.id === recipeId}
            onClick={() => setRecipe(r.id)}
          >
            {r.name}
          </SealButton>
        ))}
      </div>
      <div className="growth-plan">
        <h3>{plan.recipe.name}</h3>
        <SealBadge variant="ink">需{getRealmConfig(plan.recipe.realmId).name}</SealBadge>
        <ul>
          {plan.recipe.materials.map((m) => (
            <li key={m.materialId}>
              {CRAFTING_CONFIG.materials.find((x) => x.id === m.materialId)?.name}{' '}
              <GameNumber value={m.quantity} /> · 持有{' '}
              <GameNumber value={getMaterialAmount(p, m.materialId)} />
            </li>
          ))}
        </ul>
        <p>
          成丹率 {(plan.successRate * 100).toFixed(0)}% · 成丹后丹纹率{' '}
          {(plan.patternedChance * 100).toFixed(0)}%
        </p>
        <p
          className="sect-intro"
          title={`每炉丹纹概率 ${(plan.successRate * plan.patternedChance * 100).toFixed(1)}%`}
        >
          每炉丹纹概率约 {Math.round(plan.successRate * plan.patternedChance * 100)}%
        </p>
      </div>
      <div className="map-action-row">
        <SealButton
          variant={fire ? 'jade' : 'ink'}
          aria-pressed={fire}
          disabled={!hasSectWorkshop(p)}
          onClick={() => setFire((v) => !v)}
        >
          宗门地火 · {fire ? '启用' : '停用'}
        </SealButton>
        <SealButton
          variant="gold"
          disabled={!plan.available}
          onClick={() => run({ type: 'craft', recipeId, useSectFire: fire })}
        >
          开炉炼丹
        </SealButton>
      </div>
      <Notice text={notice} />
    </ScrollCard>
  );
}
export function ArtifactPanel() {
  const p = useGameStore((s) => s.player),
    [selected, setSelected] = useState<number[]>([]),
    [iron, setIron] = useState(0),
    [confirm, setConfirm] = useState(false),
    { notice, run } = useGrowthFeedback();
  const eligible = realmMeets(p, CRAFTING_CONFIG.artifact.unlockRealm),
    a = p.natalArtifact,
    gear = p.inventory.filter((i) => getItemConfig(i.itemId)?.category === 'equipment'),
    max = CRAFTING_CONFIG.artifact.experienceThresholds.length,
    nextThreshold = CRAFTING_CONFIG.artifact.experienceThresholds[a.level];
  const exp =
    iron * CRAFTING_CONFIG.artifact.ironExpPerUnit +
    gear
      .filter((i) => selected.includes(i.instanceId))
      .reduce(
        (sum, i) =>
          sum +
          CRAFTING_CONFIG.artifact.qualityExp[getItemConfig(i.itemId)!.quality] +
          i.enhanceLevel * CRAFTING_CONFIG.artifact.enhanceExpPerLevel,
        0,
      );
  return (
    <ScrollCard variant="jade">
      <div className="growth-panel-heading">
        <img src="/assets/icons/item_artifact.png" alt="" />
        <div>
          <h2>{a.name}</h2>
          <p className="sect-intro">
            {eligible
              ? `${a.level} 阶 · ${statText(CRAFTING_CONFIG.artifact.statsPerLevel, a.level)}`
              : `${getRealmConfig(CRAFTING_CONFIG.artifact.unlockRealm).name}解锁本命法宝`}
          </p>
        </div>
      </div>
      {eligible && (
        <>
          <JadeProgressBar
            label="器灵经验"
            ratio={nextThreshold ? a.experience / nextThreshold : 1}
            valueText={`${formatGameNumber(a.experience)}${nextThreshold ? ` / ${formatGameNumber(nextThreshold)}` : ' · 本期满阶'}`}
          />
          <p className="sect-intro">
            温养只吞噬纳戒中的淘汰装备；锁定与穿戴中的装备不参与。已继承的旧装为
            +0，强化仍留在新装备上。
          </p>
          <div className="growth-gear-picks" role="group" aria-label="选择吞噬装备">
            {gear.map((i) => (
              <SealButton
                key={i.instanceId}
                variant={selected.includes(i.instanceId) ? 'jade' : 'ink'}
                disabled={i.locked || a.level >= max}
                aria-pressed={selected.includes(i.instanceId)}
                aria-label={`吞噬选择${getItemConfig(i.itemId)?.name}实例${i.instanceId}`}
                onClick={() =>
                  setSelected((ids) =>
                    ids.includes(i.instanceId)
                      ? ids.filter((id) => id !== i.instanceId)
                      : [...ids, i.instanceId],
                  )
                }
              >
                {getItemConfig(i.itemId)?.name} +{i.enhanceLevel}
                {i.locked ? ' · 已锁定' : ''}
              </SealButton>
            ))}
          </div>
          {!gear.length && <p className="sect-intro">暂无淘汰装备，可先以玄铁温养。</p>}
          <p className="sect-meta">
            玄铁持有 <GameNumber value={resourceUnits(p.resources.iron)} /> · 已选{' '}
            <GameNumber value={iron} /> · 预计器灵经验 +<GameNumber value={exp} />
          </p>
          <div className="map-action-row">
            {CRAFTING_CONFIG.artifact.ironPresets.map((n) => (
              <SealButton
                key={n}
                variant="ink"
                disabled={resourceUnits(p.resources.iron) < iron + n || a.level >= max}
                onClick={() => setIron((x) => x + n)}
              >
                玄铁 +{n}
              </SealButton>
            ))}
            <SealButton
              variant="ink"
              onClick={() => {
                setIron(0);
                setSelected([]);
              }}
            >
              清空选择
            </SealButton>
          </div>
          <SealButton
            className="w-full mt-4"
            variant="gold"
            disabled={!exp || a.level >= max}
            onClick={() => setConfirm(true)}
          >
            温养本命法宝
          </SealButton>
        </>
      )}
      <Notice text={notice} />
      <ScrollModal open={confirm} title="温养 · 请核对" onClose={() => setConfirm(false)}>
        <p className="mud-flavor">
          将吞噬 <GameNumber value={selected.length} /> 件选中装备与{' '}
          <GameNumber value={iron} /> 玄铁，转化为 <GameNumber value={exp} />{' '}
          器灵经验。装备本体会移出纳戒。
        </p>
        <SealButton
          variant="gold"
          className="w-full"
          onClick={() => {
            if (run({ type: 'artifact', instanceIds: selected, iron }).ok) {
              setSelected([]);
              setIron(0);
              setConfirm(false);
            }
          }}
        >
          确认温养
        </SealButton>
        <Notice text={notice} />
      </ScrollModal>
    </ScrollCard>
  );
}
function InheritancePreview({ player }: { player: PlayerState }) {
  const [id, setId] = useState(0);
  const candidates = player.inventory.filter((entry) => {
    const gear = getGearConfig(entry.itemId);
    return gear && player.equipmentSlots[gear.slot];
  });
  const candidate = candidates.find((entry) => entry.instanceId === id);
  const gear = candidate && getGearConfig(candidate.itemId);
  const current = gear && player.equipmentSlots[gear.slot];
  const preview = candidate ? equipGearWithInherit(player, id) : undefined;
  return (
    <details className="sect-inheritance">
      <summary>换装无损继承预览</summary>
      {candidates.length ? (
        <label>
          纳戒中的同部位替换装备
          <select
            value={candidate?.instanceId ?? ''}
            onChange={(event) => setId(Number(event.target.value))}
          >
            <option value="">选择一件装备</option>
            {candidates.map((entry) => (
              <option key={entry.instanceId} value={entry.instanceId}>
                {getItemConfig(entry.itemId)?.name} +{entry.enhanceLevel} · #
                {entry.instanceId}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>暂无可替换的同部位装备。</p>
      )}
      {preview?.ok && current ? (
        <p>
          {getItemConfig(current.itemId)?.name} +{current.enhanceLevel} → +0 退回纳戒。
          {getItemConfig(preview.detail.itemId)?.name}将以 +
          {preview.nextState.equipmentSlots[preview.detail.slot]?.enhanceLevel} 穿戴。
        </p>
      ) : (
        preview &&
        !preview.ok && <p className="sect-notice">两件装备都已强化，无法合并继承。</p>
      )}
    </details>
  );
}
export function GearWorkshop() {
  const p = useGameStore((s) => s.player),
    { notice, run } = useGrowthFeedback();
  return (
    <>
      <ScrollCard variant="gold">
        <h2 className="sect-subtitle">炼器房 · 六器精进</h2>
        <p className="sect-intro">
          换装时自动无损继承旧装强化，旧装归零退回纳戒。两件均已强化时拒绝合并，避免丢失投入。
        </p>
        <InheritancePreview player={p} />
        <div className="growth-enhance-grid">
          {SKILL_CONFIG.equipmentSlots.map((slot) => {
            const gear = p.equipmentSlots[slot.id],
              cost = getEquipmentEnhancePlan(p, slot.id);
            return (
              <div key={slot.id}>
                <h3>
                  {slot.name} · {gear ? getItemConfig(gear.itemId)?.name : '未穿戴'}
                </h3>
                <p className="sect-meta">
                  强化 +{gear?.enhanceLevel ?? 0}
                  {cost ? (
                    <>
                      {' '}
                      · 玄铁 <GameNumber value={cost.iron} /> / 灵石{' '}
                      <GameNumber value={cost.spiritStone} />
                    </>
                  ) : (
                    ' · 无可用强化'
                  )}
                </p>
                <SealButton
                  variant="jade"
                  disabled={
                    !cost ||
                    resourceUnits(p.resources.iron) < cost.iron ||
                    resourceUnits(p.resources.spiritStone) < cost.spiritStone
                  }
                  aria-label={`强化${slot.name}`}
                  onClick={() => run({ type: 'enhance', slot: slot.id })}
                >
                  强化{cost ? ` · 属性 ×${fmtMultiplier(cost.multiplier)}` : ''}
                </SealButton>
              </div>
            );
          })}
        </div>
        <Notice text={notice} />
      </ScrollCard>
      <ArtifactPanel />
    </>
  );
}
export function SectWorkshop({ kind }: { kind: 'pill' | 'gear' }) {
  const p = useGameStore((s) => s.player);
  return hasSectWorkshop(p) ? (
    kind === 'pill' ? (
      <PillWorkshop />
    ) : (
      <GearWorkshop />
    )
  ) : (
    <ScrollCard>
      <h2 className="sect-subtitle">{kind === 'pill' ? '炼丹房' : '炼器房'}</h2>
      <SealBadge variant="ink">
        需{getRealmConfig(CRAFTING_CONFIG.sectWorkshop.realmId).name} ·{' '}
        {SECT_RANKS[CRAFTING_CONFIG.sectWorkshop.minRank].name}及以上
      </SealBadge>
      <p className="sect-intro">先晋升职务，再借本门地火精进丹器。</p>
    </ScrollCard>
  );
}
export function MaterialPanel({ mode }: { mode: 'refine' | 'donate' }) {
  const p = useGameStore((s) => s.player),
    { notice, run } = useGrowthFeedback();
  const [donation, setDonation] = useState<{ materialId: string; amount: number } | null>(
    null,
  );
  const plannedMaterial =
    donation && CRAFTING_CONFIG.materials.find((m) => m.id === donation.materialId);
  const materials = CRAFTING_CONFIG.materials.filter(
    (m) => mode === 'donate' || m.refineRatio,
  );
  return (
    <ScrollCard variant="jade">
      <h2 className="sect-subtitle">
        {mode === 'refine' ? '灵材提纯 · 十合一' : '大殿灵材捐献'}
      </h2>
      <p className="sect-intro">
        {mode === 'refine'
          ? '富余灵草与玄铁凝成高阶主材，余量保留。'
          : '闲置灵材归入本门，换取贡献。锁定的纳戒材料不计入可用数量。'}
      </p>
      <ul className="growth-materials">
        {materials.map((m) => {
          const amount = getMaterialAmount(p, m.id),
            all = mode === 'refine' ? Math.floor(amount / m.refineRatio!) : amount,
            available = all > 0 && (mode === 'refine' || !!p.sect.currentSectId);
          return (
            <li key={m.id}>
              <div>
                <h3>{m.name}</h3>
                <p className="sect-meta">
                  可用 <GameNumber value={amount} /> ·{' '}
                  {mode === 'refine'
                    ? `${m.refineRatio} → ${getItemConfig(m.outputItemId!)?.name}`
                    : `每份贡献 +${m.contributionPerUnit}`}
                </p>
              </div>
              <div className="growth-row-buttons">
                <SealButton
                  variant="jade"
                  disabled={!available}
                  aria-label={`${mode === 'refine' ? '提纯' : '捐献'}${m.name}一份`}
                  onClick={() =>
                    mode === 'refine'
                      ? run({ type: 'refine', materialId: m.id, batches: 1 })
                      : setDonation({ materialId: m.id, amount: 1 })
                  }
                >
                  {mode === 'refine' ? '提纯一份' : '捐献一份'}
                </SealButton>
                <SealButton
                  variant="ink"
                  disabled={!available}
                  aria-label={`${mode === 'refine' ? '提纯' : '捐献'}${m.name}全部`}
                  onClick={() =>
                    mode === 'refine'
                      ? run({ type: 'refine', materialId: m.id, batches: all })
                      : setDonation({ materialId: m.id, amount: all })
                  }
                >
                  全部
                </SealButton>
              </div>
            </li>
          );
        })}
      </ul>
      {mode === 'donate' && (
        <ScrollModal
          open={!!donation}
          title="确认灵材捐献"
          onClose={() => setDonation(null)}
        >
          {donation && plannedMaterial && (
            <>
              <p className="sect-intro">
                {plannedMaterial.name} <GameNumber value={donation.amount} suffix=" 份" /> ·
                将获得{' '}
                <GameNumber
                  value={donation.amount * plannedMaterial.contributionPerUnit}
                  suffix=" 贡献"
                />
                。
              </p>
              <SealButton
                disabled={getMaterialAmount(p, donation.materialId) < donation.amount}
                onClick={() => {
                  run({ type: 'donate', ...donation });
                  setDonation(null);
                }}
              >
                确认捐献
              </SealButton>
            </>
          )}
        </ScrollModal>
      )}
      <Notice text={notice} />
    </ScrollCard>
  );
}
export function CompanionPanel() {
  const p = useGameStore((s) => s.player),
    [feeding, setFeeding] = useState<string | null>(null),
    { notice, run } = useGrowthFeedback(),
    capacity = CRAFTING_CONFIG.companionCapacity[p.realm.realmId];
  const contracts = p.inventory.filter((i) =>
      CRAFTING_CONFIG.companions.some((c) => c.contractItemId === i.itemId),
    ),
    food = p.inventory.filter((i) =>
      CRAFTING_CONFIG.pillFeed.some(
        (f) =>
          f.itemId === i.itemId &&
          realmMeets(p, getRealmConfig(f.expiresAfterRealm).nextRealmId ?? 'future'),
      ),
    );
  return (
    <ScrollCard variant="jade">
      <div className="growth-panel-heading">
        <img src="/assets/icons/item_beast.png" alt="" />
        <div>
          <h2>灵兽与道友</h2>
          <p className="sect-intro">低阶丹药温养旧友，助战不占用招式槽。</p>
        </div>
      </div>
      <JadeProgressBar
        label="助战位"
        ratio={p.companions.activeIds.length / capacity}
        valueText={`${p.companions.activeIds.length}/${capacity}`}
      />
      <ul className="growth-companions">
        {p.companions.owned.map((c) => {
          const cfg = getCompanionDef(c.id)!,
            active = p.companions.activeIds.includes(c.id),
            next = CRAFTING_CONFIG.companionExperienceThresholds[c.level];
          return (
            <li key={c.id}>
              <h3>
                {cfg.name} · {c.level} 级
              </h3>
              <p className="sect-meta">
                亲密 {c.friendship}/{CRAFTING_CONFIG.friendshipMax} · 每{' '}
                {cfg.assist.intervalRounds} 回合「{cfg.assist.name}」
              </p>
              <JadeProgressBar
                label={`${cfg.name}经验`}
                ratio={next ? c.experience / next : 1}
                valueText={`${c.experience}${next ? ` / ${next}` : ' · 满级'}`}
              />
              <div className="map-action-row">
                <SealButton
                  variant={active ? 'ink' : 'jade'}
                  disabled={!active && p.companions.activeIds.length >= capacity}
                  aria-label={`${active ? '收回' : '出战'}${cfg.name}`}
                  onClick={() =>
                    run({
                      type: 'companions',
                      ids: active
                        ? p.companions.activeIds.filter((id) => id !== c.id)
                        : [...p.companions.activeIds, c.id],
                    })
                  }
                >
                  {active ? '收回' : '出战'}
                </SealButton>
                <SealButton variant="gold" onClick={() => setFeeding(c.id)}>
                  喂丹 · {cfg.name}
                </SealButton>
              </div>
            </li>
          );
        })}
      </ul>
      {!p.companions.owned.length && (
        <p className="sect-intro">尚无契约灵兽。御灵谷入门礼或宗门坊市可得契约。</p>
      )}
      <div className="growth-contracts">
        {contracts.map((i) => (
          <SealButton
            key={i.instanceId}
            variant="gold"
            disabled={
              i.locked ||
              p.companions.owned.some(
                (c) => getCompanionDef(c.id)?.contractItemId === i.itemId,
              )
            }
            onClick={() => run({ type: 'contract', instanceId: i.instanceId })}
          >
            契约{getItemConfig(i.itemId)?.name}
          </SealButton>
        ))}
      </div>
      <Notice text={notice} />
      <ScrollModal
        open={feeding !== null}
        title="旧丹养灵"
        onClose={() => setFeeding(null)}
      >
        <p className="sect-intro">
          仅使用低于当前境界的过期丹药，每次消耗一颗。锁定丹药不可喂食。
        </p>
        <ul className="growth-feed-pills">
          {food.map((i) => {
            const f = CRAFTING_CONFIG.pillFeed.find((x) => x.itemId === i.itemId)!;
            return (
              <li key={i.instanceId}>
                <p>
                  {getItemConfig(i.itemId)?.name} ×{i.quantity}
                </p>
                <p className="sect-meta">
                  经验 +{f.experience} · 亲密 +{f.friendship}
                </p>
                <SealButton
                  variant="jade"
                  disabled={i.locked}
                  aria-label={`喂食${getItemConfig(i.itemId)?.name}`}
                  onClick={() =>
                    run({
                      type: 'feedCompanion',
                      companionId: feeding!,
                      pillInstanceId: i.instanceId,
                    })
                  }
                >
                  喂食
                </SealButton>
              </li>
            );
          })}
        </ul>
        {!food.length && <p className="sect-intro">暂无过期低阶丹药，可前往纳戒确认。</p>}
        <Notice text={notice} />
      </ScrollModal>
    </ScrollCard>
  );
}
export function DaoCodexPanel() {
  const p = useGameStore((s) => s.player);
  return (
    <ScrollCard variant="gold">
      <h2 className="sect-subtitle">万法归宗 · 道藏图鉴</h2>
      <SealBadge variant="gold">已点亮 {p.daoCodex.length} 部</SealBadge>
      <p className="growth-codex-total">
        永久底蕴：{statText(CRAFTING_CONFIG.codexBonusPerSkill, p.daoCodex.length)}
      </p>
      <p className="sect-intro">
        功法满重即点亮，卸下仍有微量属性。叛门收回本门专属道藏，通用底蕴不失。
      </p>
      <ul className="growth-codex-list">
        {p.daoCodex.map((id) => (
          <li key={id}>
            {SKILLS.find((s) => s.id === id)?.name}
            <SealBadge variant="jade">九重已悟</SealBadge>
          </li>
        ))}
      </ul>
      {!p.daoCodex.length && <p className="sect-intro">尚未悟透一部功法，静候九重归一。</p>}
    </ScrollCard>
  );
}

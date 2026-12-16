import { ConfirmDialog } from '../game/ConfirmButton';
import { useActionNotice } from '../game/ActionNotice';
import { ForgingWorkshop } from './ForgingWorkshop';
import { AlchemyWorkshop } from './AlchemyWorkshop';
import { AttributeNumber } from '../game/AttributeNumber';
import { AttributeBonuses } from '../game/EquipmentAttributes';
import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import { GameNumber } from '../game/GameNumber';
import { fmtMultiplier } from '../../lib/format';
import { useState } from 'react';
import {
  CRAFTING_CONFIG,
  SECT_RANKS,
  getGongfa, getLegacySkillConfig, type ManualTier,
  getPillCraftPlan,
  getMaterialAmount,
  getItemConfig,
  getCompanionDef,
  hasSectWorkshop,
  realmMeets,
  resourceUnits,
  getRealmConfig,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type GrowthCommand } from '../../stores/gameStore';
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
    [notice, setNotice] = useActionNotice('');
  return {
    notice,
    run: async (command: GrowthCommand) => {
      const result=await settledLocalAction(act(command));
      setNotice(result.message, !result.ok || result.failed ? 'cinnabar' : result.patterned ? 'gold' : 'jade');
      return result;
    },
  };
}
export function PillWorkshop() {
  const p = useGameStore((s) => s.player),
    [recipeId, setRecipe] = useState(CRAFTING_CONFIG.recipes[0].id),
    [fire, setFire] = useState(true),
    { notice, run } = useGrowthFeedback();
  const plan = getPillCraftPlan(p, recipeId, fire)!;
  const patternedId = plan.recipe.outputItemId + CRAFTING_CONFIG.patternedSuffix;
  // 破境丹等没有丹纹品的丹方不展示丹纹产物与丹纹概率。
  const patternable = !!getItemConfig(patternedId);
  const batch = plan.recipe.outputQuantity ?? 1;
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
        {CRAFTING_CONFIG.recipes.filter(r=>!r.id.startsWith('craft_pojing_')).map((r) => (
          <SealButton
            key={r.id}
            variant={r.id === recipeId ? 'jade' : 'ink'}
            aria-pressed={r.id === recipeId}
            onClick={() => setRecipe(r.id)}
          >
            <ItemName itemId={r.outputItemId} />
          </SealButton>
        ))}
      </div>
      {plan.paused ? (
        <p className="sect-intro">悟道丹用途调整中，暂不可炼制。已备材料仍保留。</p>
      ) : (
        <>
          <div className="growth-plan">
            <h3><ItemName itemId={plan.recipe.outputItemId} /> <ItemGrade itemId={plan.recipe.outputItemId} />{batch > 1 && <> · 每炉 <GameNumber value={batch} /> 颗</>}</h3>
            {patternable
              ? <p>丹纹产物 · <ItemName itemId={patternedId} /> <ItemGrade itemId={patternedId} /></p>
              : <p>此丹无丹纹品</p>}
            <SealBadge variant="ink">需<RealmLabel realmId={plan.recipe.realmId} /></SealBadge>
            {plan.toolRequired && <p className="sect-intro">{plan.toolRequired}</p>}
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
              成丹率 {(plan.successRate * 100).toFixed(0)}%
              {patternable && <> · 成丹后丹纹率 {(plan.patternedChance * 100).toFixed(0)}%</>}
            </p>
            {patternable && <p
              className="sect-intro"
              title={`每炉丹纹概率 ${(plan.successRate * plan.patternedChance * 100).toFixed(1)}%`}
            >
              每炉丹纹概率约 {Math.round(plan.successRate * plan.patternedChance * 100)}%
            </p>}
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

        </>
      )}
    </ScrollCard>
  );
}
export function SectWorkshop({ kind }: { kind: 'pill' | 'gear' }) {
  const p = useGameStore((s) => s.player);
  if(kind==='pill')return <AlchemyWorkshop/>;
  return <ForgingWorkshop/>;
}
export function CompanionPanel() {
  const p = useGameStore((s) => s.player),
    [feeding, setFeeding] = useState<string | null>(null),
    { notice, run } = useGrowthFeedback(),
    capacity = CRAFTING_CONFIG.companionCapacity[p.realm.realmId];
  const food = p.inventory.filter((i) =>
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
        <p className="sect-intro">尚无旧伙伴。新灵兽请前往灵兽苑领养。</p>
      )}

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
                  <ItemName itemId={i.itemId} /> <ItemGrade itemId={i.itemId} /> ×{i.quantity}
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

      </ScrollModal>
    </ScrollCard>
  );
}
export function DaoCodexPanel() {
  const p = useGameStore((s) => s.player);
  const grants = Object.entries(p.legacyCodexGrants ?? {});
  const legacyStats = grants.reduce((total, [, grant]) => ({
    health: total.health + grant.health, attack: total.attack + grant.attack, spirit: total.spirit + grant.spirit,
  }), { health: 0, attack: 0, spirit: 0 });
  return (
    <ScrollCard variant="gold">
      <h2 className="sect-subtitle">万法归宗 · 道藏图鉴</h2>
      <SealBadge variant="gold">已点亮 {p.daoCodex.length} 部</SealBadge>
      {grants.length > 0 && <section className="growth-codex-total">
        <p>旧道藏底蕴 <AttributeBonuses bonuses={legacyStats} /></p>
        <ul>{grants.map(([id]) => <li key={id}>{getLegacySkillConfig(id)?.name}</li>)}</ul>
      </section>}
      <p className="sect-intro">每种阶位修至圆满即可收藏。</p>
      <ul className="growth-codex-list">
        {p.daoCodex.map((entry) => {
          const [id, tier] = entry.split(':');
          const form = getGongfa(id)?.forms.find((candidate) => candidate.tier === tier as ManualTier);
          return <li key={entry}>{getGongfa(id)?.name}<SealBadge variant="jade">{form?.maxLevel} 层圆满</SealBadge></li>;
        })}
      </ul>
      {!p.daoCodex.length && <p className="sect-intro">尚未收藏圆满功法。</p>}
    </ScrollCard>
  );
}

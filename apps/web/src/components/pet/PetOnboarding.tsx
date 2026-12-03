import { useMemo, useState } from 'react';
import { CRAFTING_CONFIG, PET_CONFIG, queryPetOffer, type PetSpecies, type PlayerState } from '@xianxia/shared';
import { ScrollModal } from '../game';
import { SPECIES_COPY, STARTER_SPECIES, itemName, petReason, speciesAssist } from '../../lib/petPresentation';
import { GrantList, PetPortrait, type PetOffer, type PetYard } from './PetBits';
import { speciesName } from './PetPartner';

function StarterCard({ speciesId, selected, disabled, onPick }: { speciesId: PetSpecies; selected: boolean; disabled?: boolean; onPick: () => void }) {
  const form = PET_CONFIG.forms.find((f) => f.speciesId === speciesId && f.bloodStage === 1)!;
  const assist = speciesAssist(speciesId);
  const copy = SPECIES_COPY[speciesId];
  return (
    <li>
      <button type="button" className="pet-starter-card" aria-pressed={selected} disabled={disabled} onClick={onPick}>
        <PetPortrait speciesId={speciesId} bloodStage={1} alt="" />
        <span className="pet-starter-role">{copy.role}</span>
        <strong>{form.formName}</strong>
        <span className="pet-starter-motto">{copy.motto}</span>
        <span className="pet-starter-assist">助攻 {assist.multiplier} · {assist.channel}</span>
        <span className="pet-starter-effect">{copy.effect}</span>
      </button>
    </li>
  );
}

/** 未入宗：说明解锁条件，物种仍可了解。 */
export function PetLockedIntro({ onSect, onCodex }: { onSect: () => void; onCodex: () => void }) {
  return (
    <div className="pet-onboard">
      <p className="pet-kicker">灵兽苑 · 尚未开放</p>
      <h2>拜入宗门后，可在三只灵兽中择一为伴</h2>
      <p className="pet-muted">入宗即免费领取一只初始灵兽，并获赠兽元丹兑换券与兽血精华。凡人、锻体阶段灵兽无法出战。</p>
      <ul className="pet-starters" aria-label="初始灵兽预览">
        {STARTER_SPECIES.map((s) => <StarterCard key={s} speciesId={s} selected={false} disabled onPick={() => {}} />)}
      </ul>
      <div className="pet-actions-row pet-actions-row--center">
        <button type="button" className="pet-btn pet-btn--primary" onClick={onSect}>前往师门拜入宗门</button>
        <button type="button" className="pet-btn" onClick={onCodex}>先看图鉴</button>
      </div>
    </div>
  );
}

/** 入宗后免费三选一。 */
export function PetStarterPicker({ player, busy, onClaim }: { player: PlayerState; busy: boolean; onClaim: (speciesId: PetSpecies) => void }) {
  const [pick, setPick] = useState<PetSpecies | null>(null);
  const offer = useMemo(() => pick ? queryPetOffer(player, { type: 'starter', speciesId: pick }) : null, [pick, player]);
  return (
    <div className="pet-onboard">
      <p className="pet-kicker">入宗赠礼 · 免费三选一</p>
      <h2>择一只灵兽，结为长久伙伴</h2>
      <p className="pet-muted">选定后不可更换；其余两系之后可用兽印碎片兑换。虎、龟、鹏于主人筑基后开放。</p>
      <ul className="pet-starters" role="radiogroup" aria-label="选择初始灵兽">
        {STARTER_SPECIES.map((s) => <StarterCard key={s} speciesId={s} selected={pick === s} onPick={() => setPick(s)} />)}
      </ul>
      <ScrollModal open={!!pick} title="确认领养" onClose={() => setPick(null)} className="pet-modal">
        {pick && offer && (
          <div className="pet-confirm">
            <div className="pet-dispose-target">
              <PetPortrait speciesId={pick} bloodStage={1} size="thumb" alt="" />
              <div><b>{PET_CONFIG.forms.find((f) => f.speciesId === pick && f.bloodStage === 1)!.formName}</b><br />{speciesName(pick)}系 · {SPECIES_COPY[pick].role}</div>
            </div>
            <p>选定后不可更改。{Object.keys(offer.plan.grant).length > 0 && <>同时领取入宗赠礼：<GrantList grant={offer.plan.grant} /></>}</p>
            {offer.count === 0 && <p className="pet-error">{petReason(offer.stopReason ?? offer.plan.missing[0])}</p>}
            {offer.count > 0 && offer.plan.capacity.used >= offer.plan.capacity.maximum && <p className="pet-footnote">灵兽袋已满，领养将进入待领记录，扩容后再领。</p>}
            <div className="pet-confirm-actions">
              <button type="button" className="pet-btn" onClick={() => setPick(null)}>再想想</button>
              <button type="button" className="pet-btn pet-btn--primary" disabled={busy || offer.count === 0} onClick={() => onClaim(pick)}>
                {busy ? '提交中…' : '结为伙伴'}
              </button>
            </div>
          </div>
        )}
      </ScrollModal>
    </div>
  );
}

type LegacyArchive = NonNullable<PetYard['legacy']>;

/** 旧伙伴档案明细：ID、等级、经验、亲密、原出战，以及逐个兽契资产记录。只读展示。 */
export function PetLegacyArchiveTable({ legacy, caption }: { legacy: LegacyArchive; caption: string }) {
  const thresholds = CRAFTING_CONFIG.companionExperienceThresholds;
  return (
    <>
      <div className="pet-legacy-scroll">
        <table className="pet-legacy-table" aria-label={caption}>
          <thead><tr><th>ID</th><th>伙伴</th><th>等级</th><th>经验</th><th>亲密</th><th>原出战</th></tr></thead>
          <tbody>
            {legacy.companions.owned.map((c) => {
              const def = CRAFTING_CONFIG.companions.find((d) => d.id === c.id);
              const next = thresholds[c.level];
              return (
                <tr key={c.id}>
                  <td><code>{c.id}</code></td>
                  <td>{def?.name ?? c.id}</td>
                  <td>{c.level}</td>
                  <td>{c.experience}{next ? ` / ${next}` : ' · 满级'}</td>
                  <td>{c.friendship} / {CRAFTING_CONFIG.friendshipMax}</td>
                  <td>{legacy.companions.activeIds.includes(c.id) ? `助战 · 第 ${legacy.companions.activeIds.indexOf(c.id) + 1} 位` : '—'}</td>
                </tr>
              );
            })}
            {legacy.companions.owned.length === 0 && <tr><td colSpan={6} className="pet-muted">无旧伙伴</td></tr>}
          </tbody>
        </table>
      </div>
      <h3 className="pet-legacy-subhead">兽契资产</h3>
      {legacy.contracts.length > 0 ? (
        <div className="pet-legacy-scroll">
          <table className="pet-legacy-table" aria-label="兽契资产记录">
            <thead><tr><th>物品编号</th><th>兽契</th><th>数量</th><th>状态</th></tr></thead>
            <tbody>
              {legacy.contracts.map((c) => (
                <tr key={c.instanceId}>
                  <td><code>#{c.instanceId}</code></td>
                  <td>{itemName(c.itemId)}</td>
                  <td>{c.quantity}</td>
                  <td>{c.locked ? '已锁定' : '未锁定'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="pet-muted">无未使用兽契。</p>}
    </>
  );
}

/** 有旧伙伴存档：旧规则面板之外，展示完整旧档与补偿，由玩家选择迁入。 */
export function PetMigrationPanel({ yard, offer, busy, onMigrate }: { yard: PetYard; offer: PetOffer; busy: boolean; onMigrate: () => void }) {
  const legacy = yard.legacy;
  return (
    <div className="pet-onboard" aria-label="迁入新灵兽苑">
      <p className="pet-kicker">灵兽苑焕新</p>
      <h2>旧伙伴档案可迁入新灵兽苑</h2>
      <p className="pet-muted">迁入前，旧伙伴仍按旧规则助战，可在左侧继续调整助战与喂丹。迁入后旧伙伴效果停止，下列档案完整保留，可随时在“旧伙伴档案”中查看；新灵兽通过正常领养获得。</p>
      {legacy && <PetLegacyArchiveTable legacy={legacy} caption="迁入前旧伙伴档案" />}
      <p>补偿：<GrantList grant={offer.plan.grant} />{legacy && legacy.contracts.length > 0 && '；未使用兽契封存为历史物品，不重复折算'}</p>
      {offer.count === 0 && <p className="pet-error">{petReason(offer.stopReason ?? offer.plan.missing[0])}</p>}
      <button type="button" className="pet-btn pet-btn--primary" disabled={busy || offer.count === 0} onClick={onMigrate}>{busy ? '提交中…' : '确认迁入'}</button>
      <p className="pet-footnote">迁入只能进行一次，不可撤回。</p>
    </div>
  );
}

/** 迁入后：旧伙伴只读历史档案。 */
export function PetLegacyArchiveView({ legacy }: { legacy: LegacyArchive }) {
  return (
    <section className="pet-legacy-archive" aria-labelledby="pet-legacy-title">
      <p className="pet-kicker">历史档案 · 只读</p>
      <h2 id="pet-legacy-title">旧伙伴档案</h2>
      <p className="pet-muted pet-legacy-note">以下为迁入新灵兽苑时的旧伙伴记录。旧伙伴已停止助战与喂养，旧版兽契作为历史物品保留，均不可再操作。</p>
      <PetLegacyArchiveTable legacy={legacy} caption="旧伙伴档案" />
      <p className="pet-legacy-note">迁入补偿：{legacy.compensationEssence > 0
        ? <><GrantList grant={{ pet_essence: legacy.compensationEssence }} />（已于迁入时一次性发放）</> : '无'}</p>
    </section>
  );
}

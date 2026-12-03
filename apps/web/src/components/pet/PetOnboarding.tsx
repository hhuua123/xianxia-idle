import { useMemo, useState } from 'react';
import { CRAFTING_CONFIG, PET_CONFIG, queryPetOffer, type PetSpecies, type PlayerState } from '@xianxia/shared';
import { ScrollModal } from '../game';
import { SPECIES_COPY, STARTER_SPECIES, petReason, speciesAssist } from '../../lib/petPresentation';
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

/** 有旧伙伴存档：展示旧档与补偿后由玩家选择迁入。 */
export function PetMigrationPanel({ yard, offer, busy, onMigrate }: { yard: PetYard; offer: PetOffer; busy: boolean; onMigrate: () => void }) {
  const legacy = yard.legacy;
  return (
    <div className="pet-onboard">
      <p className="pet-kicker">灵兽苑焕新</p>
      <h2>旧伙伴档案可迁入新灵兽苑</h2>
      <p className="pet-muted">迁入前，旧伙伴仍按旧规则助战。迁入后旧伙伴效果停止，档案完整保留可查；新灵兽通过正常领养获得。</p>
      {legacy && (
        <ul className="pet-legacy">
          {legacy.companions.owned.map((c) => {
            const def = CRAFTING_CONFIG.companions.find((d) => d.id === c.id);
            return <li key={c.id}><b>{def?.name ?? c.id}</b> · {c.level} 级 · 亲密 {c.friendship}{legacy.companions.activeIds.includes(c.id) ? ' · 助战中' : ''}</li>;
          })}
          {legacy.contracts.length > 0 && <li>未使用兽契 {legacy.contracts.reduce((n, c) => n + c.quantity, 0)} 枚：封存为历史物品</li>}
        </ul>
      )}
      <p>补偿：<GrantList grant={offer.plan.grant} /></p>
      {offer.count === 0 && <p className="pet-error">{petReason(offer.stopReason ?? offer.plan.missing[0])}</p>}
      <button type="button" className="pet-btn pet-btn--primary" disabled={busy || offer.count === 0} onClick={onMigrate}>{busy ? '提交中…' : '确认迁入'}</button>
    </div>
  );
}

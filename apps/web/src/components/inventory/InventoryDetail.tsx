import { ConfirmDialog } from '../game/ConfirmButton';
import { GameButton } from '../game/GameButton';
import { PhonePanel } from '../phone/PhonePanel';
import {PetBloodCombine} from '../../pages/PetV3Page';
import {PET_SPECIES} from '@xianxia/shared';
import { GongfaArtwork } from '../gongfa/GongfaArtwork';
import { AttributeNumber } from '../game/AttributeNumber';
import { EquipmentAttributes } from '../game/EquipmentAttributes';
import { useState } from 'react';
import {
  isPojingPill, CRAFTING_CONFIG, SKILL_CONFIG, getGongfaByBook, getEquipmentSaleBlock,
  isLegacyGongfaBook, legacyBookTarget, getGongfa, meetsGongfaRealm,
  getItemConfig, isInsightPillPaused, type InventoryEntry, type PlayerState,
  SECT_PROGRESSION, getTimedCultivationPlan, CULTIVATION_MICROS_PER_POINT,
} from '@xianxia/shared';
import { ItemGrade, ItemGradeFrame, ItemName, GameNumber, SealButton, floatText } from '../game';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { getInventoryArtwork } from '../../lib/inventoryAssets';
import { previewInventoryEquip, qualityName, slotName } from '../../lib/inventoryPresentation';
import { InventoryLock } from './InventoryLock';
import { RealmLabel } from '../game/RealmGrade';

const goodReasons: Record<string, string> = {
  item_locked: '已锁定',
  equipment_sale_enhanced: '已强化',
  equipment_sale_no_price: '无出售价格',
};
export const saleBlockLabel = (reason: string) => goodReasons[reason] ?? '当前不可出售';
function Artwork({ src, fallback }: { src: string; fallback: string }) {
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  return unavailable ? <span className="inventory-art-unavailable" aria-hidden="true">藏</span> : (
    <img
      data-inventory-art
      src={failed ? fallback : src}
      alt=""
      onError={() => {
        if (!failed && src !== fallback) setFailed(true);
        else setUnavailable(true);
      }}
    />
  );
}

function GearComparison({ comparison }: { comparison: NonNullable<ReturnType<typeof previewInventoryEquip>> }) {
  const { equipped, gear, equip, before, after, inheritedLevel } = comparison;
  const [allStats, setAllStats] = useState(false);
  const rows = [...SKILL_CONFIG.statMeta, { id: 'power' as const, name: '综合战力', percent: false }];
  const visible = rows.filter((row) => allStats || row.id === 'power' || (after && Math.abs(before[row.id] - after[row.id]) > 1e-8));
  return (
    <section className="inventory-comparison" aria-label="同部位比较">
      <h3>同部位比较 <small>{slotName(gear.slot)}</small></h3>
      <p>当前装备 · {equipped ? <><ItemName itemId={equipped.itemId} /> +{equipped.enhanceLevel}</> : '当前未穿戴'}</p>
      {after ? (
        <>
          <table>
            <thead><tr><th>人物属性</th><th>换装前</th><th>换装后</th><th>变化</th></tr></thead>
            <tbody>
              {visible.map(({ id, name, percent }) => {
                const delta = after[id] - before[id];
                const change = Math.abs(delta) < 1e-8 ? 0 : delta;
                return (
                  <tr key={id}>
                    <th scope="row">{id === 'crit' ? '暴击几率' : name}</th>
                    <td><AttributeNumber value={before[id]} suffix={percent ? '%' : ''} /></td>
                    <td><AttributeNumber value={after[id]} suffix={percent ? '%' : ''} /></td>
                    <td data-change={Math.sign(change)}>
                      {change === 0 ? '不变' : <AttributeNumber value={change} signed suffix={percent ? '%' : ''} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length < rows.length || allStats ? (
            <GameButton skin="link" fit type="button" className="inventory-text-button" aria-expanded={allStats} onClick={() => setAllStats(!allStats)}>
              {allStats ? '收起未变化属性' : '查看全部属性'}
            </GameButton>
          ) : null}
          {equipped && equipped.enhanceLevel > 0 && (
            <p className="inventory-hint">新装继承 +{inheritedLevel} 强化，旧装归为 +0 后退回纳戒。</p>
          )}
        </>
      ) : (
        <div className="inventory-alert" role="status">
          {!equip.ok && equip.reason === 'enhancement_inherit_conflict'
            ? '新旧装备均已强化，无法继承。请先卸下当前装备，再决定如何换装。'
            : '当前藏物或装备状态无法换装，请同步后重新查看。'}
        </div>
      )}
    </section>
  );
}

export function InventoryDetail({ entry, player, blocked, saleBlocked = blocked, onClose, onNotice, onSell, docked, onLearn }: {
  entry: InventoryEntry;
  player: PlayerState;
  blocked: boolean;
  saleBlocked?: boolean;
  onClose: () => void;
  onNotice: (message: string) => void;
  onSell: () => void;
  docked: boolean;
  onLearn?: (id: string) => void;
}) {
  const skillAction = useGameStore((s) => s.skillAction);
  const growthAction = useGameStore((s) => s.growthAction);
  const lock = useGameStore((s) => s.lockItem);
  const sellManual = useGameStore((s) => s.sellManual);
  const [confirmManualSale, setConfirmManualSale] = useState(false);
  const item = getItemConfig(entry.itemId)!;
  const compare = previewInventoryEquip(player, entry);
  const sellBlock = getEquipmentSaleBlock(entry);
  const oldManual = isLegacyGongfaBook(item.id);
  const target = legacyBookTarget(item.id, player.sect.currentSectId);
  const canonicalBook = getGongfaByBook(item.id);
  const book = canonicalBook ?? (target ? getGongfa(target) : undefined);
  const manual = !!book || oldManual;
  const canLearn = book && (book.sectId === 'common' || book.sectId === player.sect.currentSectId) &&
    meetsGongfaRealm(player.realm.realmId, book.forms[0].realmGate) && !player.skills.learned[book.id];
  const breakthrough = isPojingPill(item.id) || item.id.endsWith('_demon') || item.id.startsWith('pet_break_') || (item.id.startsWith('alchemy_')&&item.id.endsWith('_pet'));
  const paused = isInsightPillPaused(player, item.id);
  const retreatSeconds = SECT_PROGRESSION.retreat.tokens[item.id];
  const retreat = retreatSeconds ? getTimedCultivationPlan(player, retreatSeconds) : null;
  const petMaterial=player.pets?.rulesVersion===3 && (item.id.startsWith('pet_')||item.id.endsWith('_pet'));
  const bloodSpecies=PET_SPECIES.find(s=>item.id===`pet_blood_${s}_wisp`);
  const usablePill = item.category === 'pill' && !breakthrough && !paused && !petMaterial;
  const artwork = getInventoryArtwork(item);

  const useItem = async () => {
    const result = await settledLocalAction(compare || manual
      ? skillAction({ type: compare ? 'gear' : 'learn', instanceId: entry.instanceId })
      : growthAction({ type: 'usePill', instanceId: entry.instanceId }));
    onNotice(result.message);
    if (result.ok) {
      if (!result.pending) floatText(result.message, 'jade');
      if (book) onLearn?.(book.id);
      onClose();
    }
  };

  return (
    <article className="inventory-detail" aria-label="物品详情">
      <header className="inventory-detail-title">
        <div>
          {docked ? <h2 className="inventory-item-title">
            <ItemName itemId={item.id} />{entry.locked && <InventoryLock />}
          </h2> : null}
          <p><ItemGrade itemId={item.id} /> {!item.manualTier && <span>{qualityName(item.quality)}</span>}
            {item.category === 'pill' && <> · {item.id.endsWith(CRAFTING_CONFIG.patternedSuffix) ? '丹纹丹' : '普通丹'}</>}
            {compare && <> · {slotName(compare.gear.slot)} · #{entry.instanceId} · 强化 +{entry.enhanceLevel}</>}
          </p>
        </div>
        {docked && <GameButton skin="link" fit type="button" className="inventory-text-button" onClick={onClose}>关闭详情</GameButton>}
      </header>
      <div className="inventory-artwork" data-small-art={artwork === item.icon}>
        <ItemGradeFrame itemId={item.id}>
          {canonicalBook ? <GongfaArtwork skillId={canonicalBook.id} size="main" width="512" height="512" data-inventory-art />
            : <Artwork key={artwork + item.icon} src={artwork} fallback={item.icon} />}
        </ItemGradeFrame>
      </div>
      <p className="inventory-description">{paused ? '悟道丹用途调整中，暂不可服用。已持有的丹药仍保留。' : item.description}</p>
      {retreat && <p className="inventory-hint">本次可获修为 +{(BigInt(retreat.gainMicro)/BigInt(CULTIVATION_MICROS_PER_POINT)).toLocaleString('zh-CN')}{retreat.reason ? ' · 当前不可使用，请先突破或同步修炼规则，物品不会消耗。' : ' · 不占宗门每日闭关次数。'}</p>}
      <p className="inventory-hint">
        持有 <GameNumber value={entry.quantity} />
        {compare && !sellBlock && <> · 单件售价 <GameNumber value={item.sellPrice} suffix=" 灵石" /></>}
        {compare && sellBlock && sellBlock !== 'item_locked' && <> · {saleBlockLabel(sellBlock)}，不会进入出售清单</>}
      </p>
      {book && <p className="inventory-hint">参悟 {book.name} · <RealmLabel realmId={book.forms[0].realmGate} /> · {book.sectName}
        {player.skills.learned[book.id] ? ' · 已习得' : ''}</p>}
      {oldManual && !book && <p className="inventory-hint">拜入符合资格的宗门后可参悟传承。</p>}
      {item.exclusiveSectId && <p className="inventory-alert">叛离所属宗门时收回专属秘籍，锁定不能免除断承。</p>}
      {breakthrough && <p className="inventory-hint">{petMaterial?'此丹药在灵兽修炼破境时使用。':'此丹药可在渡劫准备台选用。'}</p>}
      {player.pets?.rulesVersion===3&&bloodSpecies&&<PetBloodCombine speciesId={bloodSpecies}/>}
      {petMaterial&&<GameButton skin="secondary" fit type="button" className="pet-btn" onClick={()=>{useGameStore.getState().setActiveTab('beasts');onClose();}}>前往灵兽苑培养</GameButton>}
      {compare && <>
        <EquipmentAttributes itemId={entry.itemId} level={entry.enhanceLevel} rolls={entry.forgedRolls} />
        <PhonePanel title="同部位比较" className="phone-comparison" trigger={<>
          同部位比较{compare.after && <> · 战力 <AttributeNumber value={compare.after.power - compare.before.power} signed /></>} ›
        </>}>
          <GearComparison key={entry.instanceId} comparison={compare} />
        </PhonePanel>
      </>}
      <footer className="inventory-detail-actions">
        {(compare || manual || usablePill) && (
          <SealButton onClick={useItem} disabled={blocked || !!retreat?.reason || (compare ? !compare.equip.ok : entry.locked || (manual && !canLearn))}>
            {compare ? '穿戴装备' : manual ? '研习秘籍' : retreat ? '使用闭关令' : '服用丹药'}
          </SealButton>
        )}
        <SealButton variant="ink" disabled={blocked} onClick={async () => {
          const result = await settledLocalAction(lock(entry.instanceId));
          onNotice(result.message);
        }}>{entry.locked ? '解锁物品' : '锁定物品'}</SealButton>
        {compare && !sellBlock && <SealButton variant="ink" disabled={saleBlocked} onClick={onSell}>出售此件</SealButton>}
        {manual && item.sellPrice > 0 && !entry.locked && <>
          <SealButton variant="ink" disabled={blocked} onClick={() => setConfirmManualSale(true)}>出售一本</SealButton>
          {confirmManualSale && (
            <ConfirmDialog title="出售秘籍" label="确认出售一本" risk="change" resetKey={entry.instanceId}
              disabled={blocked} onCancel={() => setConfirmManualSale(false)} onConfirm={async () => {
                setConfirmManualSale(false);
                const result = await settledLocalAction(sellManual(entry.instanceId, 1));
                onNotice(result.message);
                if (result.ok) onClose();
              }}>
              <p>出售《{item.name}》一本，获得 {item.sellPrice} 灵石。</p>
              <p><strong>售出的秘籍无法赎回。</strong>已学功法及其进度保留。</p>
            </ConfirmDialog>
          )}
        </>}
      </footer>
    </article>
  );
}

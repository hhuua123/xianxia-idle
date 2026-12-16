import { getItemConfig, getMonster, type MapReward, type BestiarySightings } from '@xianxia/shared';
import { ScrollModal } from '../game';
import { ItemGradeFrame, ItemName } from '../game/RealmGrade';
import { formatGameNumber } from '../../utils/formatNumber';
import { groupLoot } from '../../lib/lootPresentation';
import './sweep-loot.css';

export interface SweepLoot { realmName?: string; times: number; staminaSpent: number; reward: MapReward; bestiarySightings?:BestiarySightings }

/** 一键历练结算单：灵石居首，其余藏物同物合并、按用途分组。 */
export function SweepLootModal({ loot, onClose }: { loot: SweepLoot | null; onClose: () => void }) {
  const groups = loot ? groupLoot(loot.reward.items) : [];
  const count = groups.reduce((n, g) => n + g.total, 0);
  return (
    <ScrollModal open={!!loot} title="历练所得" className="sweep-loot" closeLabel="收入行囊" onClose={onClose}>
      {loot && <>
        <p className="sweep-loot-meta">
          {loot.realmName && <>{loot.realmName} · </>}扫荡 {loot.times} 次 · 消耗地图扫荡令 {loot.times} 枚 · 精力 {loot.staminaSpent} 点
        </p>
        <div className="sweep-loot-stones">
          <span>灵石</span>
          <strong>+{formatGameNumber(loot.reward.spiritStones)}</strong>
        </div>
        {groups.length ? groups.map((g) => (
          <section key={g.id} className="sweep-loot-group" aria-label={`${g.label} ${g.total} 件`}>
            <header>
              <h3>{g.label}<small>{g.total}</small></h3>
              {g.hint && <span>{g.hint}</span>}
            </header>
            <ul>
              {g.lines.map(({ itemId, quantity }) => (
                <li key={itemId}>
                  <ItemGradeFrame itemId={itemId} className="sweep-loot-icon">
                    <img src={getItemConfig(itemId)?.icon} alt="" loading="lazy" />
                  </ItemGradeFrame>
                  <span className="sweep-loot-name"><ItemName itemId={itemId} /></span>
                  <b>×{quantity}</b>
                </li>
              ))}
            </ul>
          </section>
        )) : <p className="sweep-loot-empty">此行只得灵石，未见藏物。</p>}
        {count > 0 && <p className="sweep-loot-foot">共 {count} 件藏物已入纳戒</p>}
        {!!loot.bestiarySightings?.seenIds.length&&<section className="sweep-loot-sightings" aria-label="本次历练见闻"><h3>沿途见闻</h3>
          <p>{loot.bestiarySightings.seenIds.map(id=><span key={id}>{getMonster(id)?.name}{loot.bestiarySightings?.newIds.includes(id)&&<b>新录</b>}</span>)}</p>
          <small>本次所见已记入妖兽图鉴。</small>
        </section>}
      </>}
    </ScrollModal>
  );
}

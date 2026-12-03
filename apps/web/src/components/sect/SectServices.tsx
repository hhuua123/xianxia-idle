import { GongfaArtwork } from '../gongfa/GongfaArtwork';
import { ItemName, ItemGrade, RealmLabel, ManualTierBadge } from '../game/RealmGrade';
import { useState } from 'react';
import {
  getItemConfig,
  getSectShopOffer,
  ITEM_CONFIG,
  SECT_RANKS,
  GONGFA, getGongfaByBook, getLearnedGongfa,
  type ItemCategory,
  type PlayerState,
  type SectConfig,
} from '@xianxia/shared';
import {
  useGameStore,
  type ActionFeedback,
  type SectCommand,
} from '../../stores/gameStore';
import { GameNumber, SealBadge, SealButton } from '../game';
import { GoodsList } from './GoodsList';

export function SectLibrary({
  player,
  sect,
  run,
}: {
  player: PlayerState;
  sect: SectConfig;
  run: (command: SectCommand) => void;
}) {
  const starters = GONGFA.filter((skill) => skill.sectId === sect.id &&
    skill.acquisition.route === 'join_sect_direct_teaching');
  const [selected, setSelected] = useState(starters[0].manualItemId);
  const openSkillLoadout = useGameStore((s) => s.openSkillLoadout);
  const item = getItemConfig(selected)!;
  const skill = getGongfaByBook(selected);
  const learned = skill ? getLearnedGongfa(player, skill.id) : undefined;
  const offer = getSectShopOffer(player, sect.id, selected);
  return (
    <>
      <p className="sect-intro">专属传承在叛门时收回，锁定的秘籍副本也会收回。</p>
      <div className="sect-library">
        <ul className="sect-library-index" aria-label="藏书目录">
          {[...starters.map((skill) => ({ itemId: skill.manualItemId, minRank: 0 })), ...sect.library].map((entry) => {
            const book = getGongfaByBook(entry.itemId);
            const already = book && player.skills.learned[book.id];
            return (
              <li key={entry.itemId}>
                <button
                  type="button"
                  aria-pressed={selected === entry.itemId}
                  onClick={() => setSelected(entry.itemId)}
                >
                  <span><ItemName itemId={entry.itemId} /></span>
                  {book && <ItemGrade itemId={entry.itemId} />}
                  <small>
                    {already
                      ? '已习得'
                      : book?.acquisition.route === 'join_sect_direct_teaching' ? '入门传授'
                      : getSectShopOffer(player, sect.id, entry.itemId)?.realmRequired || entry.minRank > (player.sect.rank ?? -1)
                        ? '待解锁'
                        : '可兑换'}
                  </small>
                </button>
              </li>
            );
          })}
        </ul>
        <section className="sect-service-detail" aria-labelledby="sect-book-title">
          <h3 id="sect-book-title"><ItemName itemId={item.id} /></h3>
          {skill && <GongfaArtwork className="sect-manual-thumb" skillId={skill.id} size="main" width="512" height="512" />}
          <p>{skill?.intro ?? item.description}</p>
          {skill && <p className="sect-intro">参悟境界 · <RealmLabel realmId={skill.forms[0].realmGate} /></p>}
          {item.exclusiveSectId && (
            <SealBadge variant="gold">本门专属 · 断承收回</SealBadge>
          )}
          {learned ? (
            <>
              <p>
                <ManualTierBadge tier={learned.form.tier} /> · 已习得 <GameNumber value={learned.row.level} suffix=" 层" />
              </p>
              <SealButton onClick={() => openSkillLoadout(skill?.id)}>前往功法配招</SealButton>
            </>
          ) : offer ? (
            <>
              <p>
                所需贡献 <GameNumber value={offer.price} /> · 持有{' '}
                <GameNumber value={player.sect.contribution} />
              </p>
              {offer.rankRequired && (
                <SealBadge variant="ink">
                  {SECT_RANKS[offer.goods.minRank].name}解锁
                </SealBadge>
              )}
              <SealButton
                disabled={!offer.affordable}
                onClick={() =>
                  run({ type: 'buy', sectId: sect.id, itemId: selected })
                }
              >
                {skill ? '兑换入纳戒' : '兑换配方'}
              </SealButton>
            </>
          ) : <p>入门时直接传授。</p>}
        </section>
      </div>
    </>
  );
}

export function SectMarket({
  sect,
  onResult,
}: {
  sect: SectConfig;
  onResult: (result: ActionFeedback) => void;
}) {
  const [category, setCategory] = useState<ItemCategory | 'all'>('all');
  const groups = ITEM_CONFIG.categories.filter((entry) =>
    sect.shop.some((good) => getItemConfig(good.itemId)?.category === entry.id),
  );
  const goods = sect.shop.filter(
    (good) => category === 'all' || getItemConfig(good.itemId)?.category === category,
  );
  return (
    <>
      <p className="sect-intro">本门弟子可用贡献兑换，外派来客以灵石交易。</p>
      <div className="sect-duty-choices" role="group" aria-label="坊市品类">
        <SealButton
          variant={category === 'all' ? 'jade' : 'ink'}
          aria-pressed={category === 'all'}
          onClick={() => setCategory('all')}
        >
          全部
        </SealButton>
        {groups.map((entry) => (
          <SealButton
            key={entry.id}
            aria-pressed={category === entry.id}
            variant={category === entry.id ? 'jade' : 'ink'}
            onClick={() => setCategory(entry.id as ItemCategory)}
          >
            {entry.name}
          </SealButton>
        ))}
      </div>
      <GoodsList sectId={sect.id} goods={goods} onResult={onResult} confirmPurchase />
    </>
  );
}

import { useState } from 'react';
import { MAP_CONFIG, getItemConfig, getAlternateGongfa, getGongfaOfferQuote, getDailyWanderer, isItemForSale, unitsToMicros as unitsPrice, moduleUnlocked, SECTS, SECT_CONFIG, realmMeets } from '@xianxia/shared';
import { SECT_RULE_LABELS } from '../lib/sectPresentation';
import { ItemName, ItemGrade, RealmLabel } from '../components/game/RealmGrade';
import { GameNumber, ScrollCard, ScrollModal, SealBadge, SealButton, floatText } from '../components/game';
import { settledLocalAction, useGameStore, type MapCommand } from '../stores/gameStore';

export function MarketGuild() {
  const player = useGameStore(s=>s.player);
  const [open,setOpen]=useState(false);
  const wanderer=getDailyWanderer(player);
  const wandererBook=wanderer && getAlternateGongfa(player,wanderer.trade.itemId);
  const run=async(command:MapCommand)=>{
    const result=await settledLocalAction(useGameStore.getState().mapAction(command));
    if(!result.pending) floatText(result.message,result.ok?'jade':'cinnabar');
  };
  return <>
    <button type="button" className="pet-entry-chip" onClick={()=>setOpen(true)}>百宝商盟 · 游商</button>
    <ScrollModal open={open} title="百宝商盟" onClose={()=>setOpen(false)}>
            {wanderer && (
              <ScrollCard variant="gold">
                <div className="game-page-title">
                  <h2>{wanderer.name}</h2>
                  <SealBadge variant="gold">每日云游散修</SealBadge>
                </div>
                <p className="sect-intro">
                  {wanderer.text}
                </p>
                <div className="map-action-row">
                  <SealButton
                    variant="jade"
                    disabled={

                      player.mapProgress.wandererGiftDay === player.stamina.lastResetDayKey
                    }
                    onClick={() => run({ type: 'wandererGift' })}
                  >
                    {player.mapProgress.wandererGiftDay === player.stamina.lastResetDayKey
                      ? '今日见闻已叙'
                      : '交换今日见闻'}
                  </SealButton>
                  {isItemForSale(wanderer.trade.itemId) && <SealButton
                    variant="gold"
                    disabled={

                      player.mapProgress.wandererTradeDay ===
                        player.stamina.lastResetDayKey ||
                      (!!wandererBook && !wandererBook.eligible) ||
                      player.resources.spiritStone < unitsPrice(wanderer.trade.price)
                    }
                    onClick={() => run({ type: 'wandererTrade', inheritance: getGongfaOfferQuote(player, wanderer.trade.itemId) })}
                  >
                    散修特价 · {wandererBook && !wandererBook.itemId ? '拜入宗门后可见传承' : <>
                      <ItemName itemId={wandererBook?.itemId ?? wanderer.trade.itemId} /> <ItemGrade itemId={wandererBook?.itemId ?? wanderer.trade.itemId} />
                    </>} ·{' '}
                    <GameNumber value={wanderer.trade.price} suffix=" 灵石" />
                  </SealButton>}
                </div>
              </ScrollCard>
            )}
          <p className="sect-intro">商盟通用货物，以灵石购入。</p>

          <ul className="map-city-goods">
            {MAP_CONFIG.cityShop.map((g) => {
              const alternate = getAlternateGongfa(player, g.itemId);
              const itemId = alternate?.itemId ?? g.itemId;
              return (
              <li key={g.itemId}>
                <div>
                  <h3>{alternate && !alternate.itemId ? '拜入宗门后可见传承' : <><ItemName itemId={itemId} /> <ItemGrade itemId={itemId} /></>}</h3>
                  <p>
                    <GameNumber value={g.price} suffix=" 灵石" />{alternate?.itemId && !alternate.eligible && <> · <RealmLabel realmId={alternate.realmGate} />解锁</>}
                  </p>
                </div>
                <SealButton
                  variant="jade"
                  disabled={player.resources.spiritStone < unitsPrice(g.price) || (!!alternate && !alternate.eligible)}
                  aria-label={`购买${getItemConfig(itemId)?.name ?? '宗门传承'}`}
                  onClick={() => run({ type: 'cityBuy', itemId, inheritance: getGongfaOfferQuote(player, g.itemId) })}
                >
                  购入
                </SealButton>
              </li>
              );
            })}
          </ul>
      {moduleUnlocked(player,'sect') && <section>
        <h3>商盟解怨</h3>
          <p className="sect-intro">
            仇恨坊市价格 {SECT_RULE_LABELS.hostileMultiplier}，核心禁售。赔罪或
            <RealmLabel realmId={SECT_CONFIG.intimidationRealm}>{SECT_RULE_LABELS.intimidationRealmName}</RealmLabel>威慑可恢复中立。
          </p>

          <ul className="map-relations">
            {SECTS.map((s) => (
              <li key={s.id}>
                <div>
                  <strong>{s.name}</strong>
                  <SealBadge
                    variant={
                      player.sect.sectRelations[s.id] === 'hostile' ? 'cinnabar' : 'jade'
                    }
                  >
                    {player.sect.sectRelations[s.id] === 'hostile'
                      ? '仇恨'
                      : player.sect.sectRelations[s.id] === 'friendly'
                        ? '友善'
                        : '中立'}
                  </SealBadge>
                </div>
                {player.sect.sectRelations[s.id] === 'hostile' && (
                  <div className="map-action-row">
                    <SealButton
                      variant="gold"
                      disabled={
                        player.resources.spiritStone <
                        unitsPrice(SECT_CONFIG.appeasementSpiritStones)
                      }
                      aria-label={`赔罪${s.name}`}
                      onClick={() =>
                        run({ type: 'appease', sectId: s.id, method: 'compensation' })
                      }
                    >
                      赔罪 ·{' '}
                      <GameNumber
                        value={SECT_CONFIG.appeasementSpiritStones}
                        suffix=" 灵石"
                      />
                    </SealButton>
                    <SealButton
                      variant="ink"
                      disabled={!realmMeets(player, SECT_CONFIG.intimidationRealm)}
                      aria-label={`威慑${s.name}`}
                      onClick={() =>
                        run({ type: 'appease', sectId: s.id, method: 'intimidation' })
                      }
                    >
                      <RealmLabel realmId={SECT_CONFIG.intimidationRealm}>{SECT_RULE_LABELS.intimidationRealmName}</RealmLabel>威慑
                    </SealButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
      </section>}
    </ScrollModal>
  </>;
}

import { GameNumber } from '../components/game/GameNumber';
import { useState } from 'react';
import { MAP_CONFIG, getItemConfig, getSectConfig, resourceUnits } from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { FairPanel } from '../components/events/WorldPanels';
import { ScrollCard, SealButton, floatText } from '../components/game';
import { GoodsList } from '../components/sect/GoodsList';
export function MarketPage() {
  const [tab, setTab] = useState('city'),
    [notice, setNotice] = useState('');
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.mapAction);
  const sect = player.sect.currentSectId && getSectConfig(player.sect.currentSectId);
  return (
    <div className="space-y-5">
      <nav className="game-subnav" aria-label="坊市选择">
        {[
          ['city', '天川坊市'],
          ['fair', '天川易宝会'],
          ['sect', '本门坊市'],
        ].map(([id, name]) => (
          <SealButton key={id} variant={tab === id ? 'jade' : 'ink'} onClick={() => setTab(id)}>
            {name}
          </SealButton>
        ))}
      </nav>
      {notice && (
        <p role="status" className="sect-notice">
          {notice}
        </p>
      )}
      {tab === 'fair' ? (
        <FairPanel />
      ) : tab === 'sect' ? (
        <ScrollCard>
          <h2>本门坊市</h2>
          {sect ? (
            <GoodsList
              sectId={sect.id}
              goods={sect.shop}
              onResult={(r) => {
                setNotice(r.message);
                if (r.ok) floatText('坊市购入', 'jade');
              }}
            />
          ) : (
            <p className="sect-intro">尚未拜入师门，可先在天川坊市置办行装。</p>
          )}
        </ScrollCard>
      ) : (
        <ScrollCard>
          <h2>天川坊市</h2>
          <p className="sect-intro">
            灵石 <GameNumber value={resourceUnits(player.resources.spiritStone)} />
          </p>
          <ul className="map-city-goods">
            {MAP_CONFIG.cityShop.map((g) => (
              <li key={g.itemId}>
                <span>
                  {getItemConfig(g.itemId)?.name} ·{' '}
                  <GameNumber value={g.price} suffix=" 灵石" />
                </span>
                <SealButton
                  onClick={() => {
                    const r = act({ type: 'cityBuy', itemId: g.itemId });
                    setNotice(r.message);
                    if (r.ok) floatText('收入纳戒', 'jade');
                  }}
                >
                  购入
                </SealButton>
              </li>
            ))}
          </ul>
        </ScrollCard>
      )}
    </div>
  );
}

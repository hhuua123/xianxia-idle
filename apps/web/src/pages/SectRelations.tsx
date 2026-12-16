import { GameButton } from '../components/game/GameButton';
import { useState } from 'react';
import { unitsToMicros as unitsPrice, moduleUnlocked, SECTS, SECT_CONFIG, realmMeets } from '@xianxia/shared';
import { SECT_RULE_LABELS } from '../lib/sectPresentation';
import { RealmLabel } from '../components/game/RealmGrade';
import { GameNumber, ScrollModal, SealBadge, SealButton, floatText } from '../components/game';
import { settledLocalAction, useGameStore, type MapCommand } from '../stores/gameStore';

export function SectRelations() {
  const player = useGameStore(s=>s.player);
  const [open,setOpen]=useState(false);
  const run=async(command:MapCommand)=>{
    const result=await settledLocalAction(useGameStore.getState().mapAction(command));
    if(!result.pending) floatText(result.message,result.ok?'jade':'cinnabar');
  };
  if (!SECTS.some(s => player.sect.sectRelations[s.id] === 'hostile')) return null;
  return <>
    <GameButton skin="custom" type="button" className="pet-entry-chip" onClick={()=>setOpen(true)}>宗门关系</GameButton>
    <ScrollModal open={open} title="宗门关系" onClose={()=>setOpen(false)}>
      {moduleUnlocked(player,'sect') && <section>
        <h3>化解仇怨</h3>
          <p className="sect-intro">
            仇敌宗门不接受拜入。赔罪或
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

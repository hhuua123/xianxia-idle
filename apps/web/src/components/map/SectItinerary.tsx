import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import { useState } from 'react';
import {
  realmMeets,
  SECT_RANKS,
  type PlayerState,
  type SectConfig,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { SECT_RULE_LABELS } from '../../lib/sectPresentation';
import { GoodsList } from '../sect/GoodsList';
import { ScrollModal, SealBadge, SealButton } from '../game';
import { SectDetailModal } from './SectDetailModal';

export function SectItinerary({
  player,
  sect,
  onReturn,
}: {
  player: PlayerState;
  sect: SectConfig;
  onReturn: () => void;
}) {
  const act = useGameStore((state) => state.sectAction);
  const [dialog, setDialog] = useState<'detail' | 'visit' | 'shop'>();
  const [notice, setNotice] = useState('');
  const membership = player.sect.currentSectId;
  const home = membership === sect.id;
  const hostile = player.sect.sectRelations[sect.id] === 'hostile';
  const entry = SECT_RANKS[0];
  const qualified = realmMeets(player, entry.realmId, entry.periodIndex);
  const canJoin = !membership && qualified && !hostile;
  return (
    <>
      <div className="atlas-tags">
        <SealBadge variant="jade">{sect.style}</SealBadge>
        <SealBadge variant={hostile ? 'cinnabar' : home ? 'jade' : 'ink'}>
          {hostile ? '叛门敌视' : home ? '本宗' : membership ? '中立' : '未入宗'}
        </SealBadge>
      </div>
      <p className="mud-flavor">{sect.intro}</p>
      <blockquote className="atlas-motto">
        <strong>山门见闻</strong>
        <p>{sect.motto}</p>
      </blockquote>
      <dl className="atlas-preview">
        <div>
          <dt>入门见面礼</dt>
          <dd><ItemName itemId={sect.giftItemId} /> <ItemGrade itemId={sect.giftItemId} /></dd>
        </div>
        <div>
          <dt>主修心法</dt>
          <dd>{sect.signatureSkills.origin.name}</dd>
        </div>
      </dl>
      {!membership && !qualified && (
        <p className="sect-intro">需达<RealmLabel realmId={entry.realmId}>练气期</RealmLabel>方可拜师。</p>
      )}
      {!membership && hostile && (
        <p className="sect-intro">山门拒绝叛门者拜师。可前往天川商盟化解仇恨。</p>
      )}
      {notice && !dialog && (
        <p className="sect-notice" role="status">
          {notice}
        </p>
      )}
      <div className="atlas-panel-actions atlas-sect-actions">
        <SealButton
          variant="ink"
          onClick={() => {
            setNotice('');
            setDialog('detail');
          }}
        >
          查看宗门详情
        </SealButton>
        <SealButton
          variant="jade"
          disabled={!membership && !canJoin}
          onClick={async () => {
            if (home) onReturn();
            else if (membership) {
              setNotice('');
              setDialog('visit');
            } else setNotice((await settledLocalAction(act({ type: 'join', sectId: sect.id }))).message);
          }}
        >
          {home ? '回到宗门' : membership ? '前往拜访' : '去拜入宗门'}
        </SealButton>
      </div>
      <SectDetailModal
        sect={sect}
        open={dialog === 'detail'}
        onClose={() => setDialog(undefined)}
      />
      <ScrollModal
        open={dialog === 'visit' || dialog === 'shop'}
        title={dialog === 'shop' ? `${sect.name} · 坊市` : `${sect.name} · 客访`}
        className="atlas-sect-modal"
        onClose={() => setDialog(undefined)}
      >
        {hostile && (
          <p className="atlas-hostile">
            叛门敌视 · 坊市按原价 {SECT_RULE_LABELS.hostileMultiplier} 收费，核心商品禁售。
          </p>
        )}
        {dialog === 'shop' ? (
          <>
            {notice && (
              <p className="sect-notice" role="status">
                {notice}
              </p>
            )}
            <GoodsList
              sectId={sect.id}
              goods={sect.shop}
              onResult={(result) => setNotice(result.message)}
            />
          </>
        ) : (
          <>
            <p className="mud-flavor">{sect.intro}</p>
            <blockquote className="atlas-motto">{sect.motto}</blockquote>
            <SealButton variant="jade" onClick={() => setDialog('shop')}>
              访问他派坊市
            </SealButton>
          </>
        )}
      </ScrollModal>
    </>
  );
}

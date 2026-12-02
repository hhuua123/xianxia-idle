import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import type { SectConfig } from '@xianxia/shared';
import { ScrollModal, SealBadge } from '../game';

const skillLabels = {
  origin: '主修本源心法',
  attack: '代表攻击技能',
  defense: '代表防御 / 身法',
  secret: '镇派秘法',
} as const;

export function SectDetailModal({
  sect,
  open,
  onClose,
}: {
  sect: SectConfig;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <ScrollModal
      open={open}
      focusTitle
      title={`宗门志 · ${sect.name}`}
      className="atlas-sect-modal"
      onClose={onClose}
    >
      <div className="atlas-dossier-body" role="region" aria-label="宗门详录正文" tabIndex={0}>
        <section className="atlas-sect-profile">
          <img src={sect.badge} alt="" />
          <div>
            <h3>门派渊源</h3>
            <p>{sect.intro}</p>
            <blockquote>{sect.motto}</blockquote>
          </div>
        </section>
        <section className="atlas-dossier-section">
          <h3>宗门传承</h3>
          <dl className="atlas-dossier-grid">
            {(Object.keys(skillLabels) as (keyof typeof skillLabels)[]).map((role) => (
              <div key={role}>
                <dt>{skillLabels[role]}</dt>
                <dd>
                  <strong>{sect.signatureSkills[role].name}</strong>
                  <p>{sect.signatureSkills[role].summary}</p>
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="atlas-dossier-section">
          <h3>入门见面礼</h3>
          <p>
            <strong><ItemName itemId={sect.giftItemId} /></strong>{' '}
            <ItemGrade itemId={sect.giftItemId} /> <SealBadge variant="ink">{sect.starterGiftDetail.attributes}</SealBadge>
          </p>
          <p>{sect.starterGiftDetail.origin}</p>
        </section>
        <section className="atlas-dossier-section">
          <h3>宗门核心人物录</h3>
          <ul className="atlas-figures">
            {sect.keyFigures.map((figure) => (
              <li key={figure.name}>
                <div className="sect-dossier-person">
                  <img src={figure.avatar} alt="" />
                  <div>
                    <strong>{figure.name}</strong>
                    <span>
                      {figure.role} · <RealmLabel realmId={figure.realmId}>{figure.realm}</RealmLabel>
                    </span>
                  </div>
                </div>
                <p>{figure.bio}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ScrollModal>
  );
}

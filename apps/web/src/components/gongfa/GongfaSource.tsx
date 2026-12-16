import { GameButton } from '../game/GameButton';
import { moduleUnlocked } from '@xianxia/shared';
import { GONGFA_ALTERNATE_SOURCES, getSectShopOffer, learnSkillFromManual, legacyBookTarget, type GongfaDefinition, type PlayerState } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { gongfaNumber } from './GongfaRequirements';

const sourceNames: Record<string, string> = {
  fair_star_chart_inheritance: '天川集市',
  wanderer_clear_mind_inheritance: '散修游商',
  wanderer_armor_break_inheritance: '散修游商',
  forbidden_floor5_star_chart_inheritance: '宗门禁地第五层',
};

export function GongfaSource({ skill, player }: { skill: GongfaDefinition; player: PlayerState }) {
  const visit = useGameStore((s) => s.visitGongfaDestination);
  const { sectId, sectName } = skill;
  const { route, priceContribution } = skill.acquisition;
  const own = player.sect.currentSectId === sectId;
  const unlearned = !player.skills.learned[skill.id];
  const alternates = [...new Set(GONGFA_ALTERNATE_SOURCES.filter((entry) =>
    entry.offerId !== 'city_focus_inheritance' && sectId !== 'common' && entry.skillBySect[sectId] === skill.id,
  ).map((entry) => sourceNames[entry.offerId]))];
  const offer = unlearned && own && route === 'own_sect_library'
    ? getSectShopOffer(player, sectId, skill.manualItemId) : undefined;
  const manual = unlearned && (sectId === 'common' || own)
    ? player.inventory.find(({ instanceId, itemId, locked }) => {
      if (locked || (itemId !== skill.manualItemId && legacyBookTarget(itemId, player.sect.currentSectId) !== skill.id))
        return false;
      const result = learnSkillFromManual(player, instanceId);
      return result.ok && result.detail?.skillId === skill.id;
    }) : undefined;

  return <section className="gongfa-source" aria-label="功法来源">
    <p className="gongfa-note">
      来源 · {route === 'initial_character_grant' ? '初入修行传授'
        : route === 'join_sect_direct_teaching' ? `拜入${sectName}传授`
        : `${sectName}藏书阁 · ${gongfaNumber(priceContribution)} 贡献`}
      {alternates.length > 0 && <> · {alternates.join('、')}</>}
    </p>
    {manual && <GameButton skin="link" fit type="button" className="gongfa-link" onClick={() => visit(manual.instanceId)}>前往纳戒参悟</GameButton>}
    {!manual && offer && !offer.memberOnly && !offer.forbidden && !offer.paused && <>
      {offer.rankRequired ? <p className="gongfa-note">当前宗门职级尚未达到兑换要求。</p>
        : offer.realmRequired ? <p className="gongfa-note">达到本页境界门槛后可兑换。</p>
        : <GameButton skin="link" fit type="button" className="gongfa-link" onClick={() => visit('library')}>
          {`前往藏书阁兑换（需 ${gongfaNumber(offer.price)} 贡献，当前 ${gongfaNumber(player.sect.contribution)}）`}
        </GameButton>}
    </>}
    {unlearned && sectId !== 'common' && !own && <>
      <p className="gongfa-note">需为{sectName}弟子。</p>
      {player.sect.currentSectId
        ? <p className="gongfa-note">转派须先自行叛门，会失去本门专属功法及层数、专属秘籍（含锁定副本）、职务和未用贡献。</p>
        : moduleUnlocked(player,'sect') && <GameButton skin="link" fit type="button" className="gongfa-link" onClick={() => useGameStore.getState().setActiveTab('sect')}>前往师门查看入门条件</GameButton>}
    </>}
  </section>;
}

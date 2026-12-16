import {MifaStudy} from '../components/gongfa/Mifa';
import { GameButton } from '../components/game/GameButton';
import { useState, type Ref } from 'react';
import { useGameStore } from '../stores/gameStore';
import { GameBackButton } from '../components/game';
import { GongfaLoadout } from '../components/gongfa/GongfaLoadout';
import { GongfaArena } from '../components/gongfa/GongfaArena';
import { gongfaNumber } from '../components/gongfa/GongfaRequirements';
import './gongfa.css';

export function GongfaPage({ backRef }: { backRef: Ref<HTMLButtonElement> }) {
  const player = useGameStore((state) => state.player);
  const focusId = useGameStore((state) => state.gongfaFocusId);
  const [mifa,setMifa]=useState(false);
  const training = useGameStore((state) => state.neishiPanel === 'training');
  const setPanel = useGameStore((state) => state.setNeishiPanel);
  const setTab = useGameStore((state) => state.setActiveTab);
  const [fromArena, setFromArena] = useState(false);
  return (
    <>
      <header className="gongfa-header">
        <GameBackButton
          className="gongfa-back"
          ref={backRef}
          onClick={() => setTab('cultivate')}
        />
        <nav aria-label="功法功能">
          <GameButton skin="tab" fit type="button" aria-pressed={!training&&!mifa} onClick={() => {setMifa(false);setPanel('skills')}}>
            功法配招
          </GameButton>
          <GameButton skin="tab" fit
            type="button"
            aria-pressed={training&&!mifa}
            onClick={() => {setMifa(false);setPanel('training')}}
          >
            演武木人桩
          </GameButton>
        <GameButton skin="tab" fit aria-pressed={mifa} onClick={()=>setMifa(true)}>秘法修炼</GameButton></nav>
        <span className="gongfa-qi">
          {player.qiV2 ? '主阵灵气' : player.qiEconomyRulesVersion ? '基础灵气' : '灵气储备'}{' '}
          <strong>
            {gongfaNumber(player.spiritQi)}
          </strong>
          {!!player.migrationStudyQiCredit && <small>迁移额度 {gongfaNumber(player.migrationStudyQiCredit)}</small>}
        </span>
      </header>
      <div
        className="lobby-subview-content gongfa-content"
        key={training ? 'training' : 'skills'}
      >
        {mifa?<MifaStudy player={player}/>:training ? (
          <GongfaArena player={player} onLoadout={() => { setFromArena(true); setPanel('skills'); }} />
        ) : (
          <GongfaLoadout player={player} initialSkillId={fromArena ? null : focusId}
            initialTrack={fromArena ? 'attack' : undefined}
            onTraining={() => setPanel('training')} />
        )}
      </div>
    </>
  );
}

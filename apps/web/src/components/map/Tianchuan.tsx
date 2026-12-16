import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import {useEffect, useState, useSyncExternalStore} from 'react';
import {TIANCHUAN, isStoryCompleted} from '@xianxia/shared';
import {playStory} from '../../services/storyDirector';
import {useGameStore} from '../../stores/gameStore';
import {syncClient} from '../../services/syncClient';
import {confirmProgressionAction} from '../../services/confirmedProgression';
import {SealButton} from '../game';
import './tianchuan.css';

export function Tianchuan() {
  const p=useGameStore(s=>s.player);
  const sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const [error,setError]=useState('');
  const [fighting,setFighting]=useState(false);
  const seen=isStoryCompleted(p,'tianchuan');
  const count=p.mapProgress.tianchuanCleared ?? 0;
  const stage=TIANCHUAN.stages[count];
  useEffect(()=>{if(!seen && !count) playStory('tianchuan');},[seen,count]);
  const fight=async()=>{
    setFighting(true);
    setError('');
    try {
      const {feedback}=await confirmProgressionAction(()=>useGameStore.getState().mapAction({type:'streetFight',stage:count+1}));
      if(!feedback.ok) setError(feedback.message);
    } finally { setFighting(false); }
  };
  const enemy=stage && TIANCHUAN.foes[stage.enemy];
  return <section className="tc-chapter" aria-label="天川十关">
    <header><span>一篓春生 · 战斗入门</span><strong>已过 {count} / {TIANCHUAN.stages.length} 关</strong></header>
    <ol>{TIANCHUAN.stages.map((s,i)=><li key={s.name} aria-label={s.name} aria-current={i===count?'step':undefined} data-clear={i<count}>{i<count?'✓':i+1}</li>)}</ol>
    <div className="tc-art">
      <img src={enemy ? enemy.image : '/assets/npc/npc_youth_f5.webp'} alt={enemy?.name ?? '苏若竹'} />
      <div>
        <small>{enemy?.name ?? '新结道友 · 苏若竹'}</small>
        <h3>{stage ? '第'+(count+1)+'关 · '+stage.name : '十关已过 · 药至灯明'}</h3>
        <p>“{stage?.line ?? '灯芯都剪了三回，你终于回来啦。阿婆服过药，已经能坐起身了。'}”</p>
      </div>
    </div>
    <div className="tc-teach">
      <img src="/assets/system/sprite_talk.webp" alt="天机精灵"/>
      <p>{stage?.tip ?? '账本已交给街坊，义诊铺门前又排起了长队。若竹留下一枚传音符，回大厅就能在道友录里见到她。'}</p>
    </div>
    <footer>
      {stage ? <><span>首胜 · 灵石 × {stage.stones}<small>不耗精力 · 落败可重试</small></span>
        <SealButton variant="jade" disabled={fighting || syncClient.hasBlockingWrite() || !seen} onClick={fight}>{fighting?'交手中…':'迎战'}</SealButton></>
      : <>
        <GameButton skin="secondary" onClick={()=>playStory('tianchuan',{record:false})}>重温剧情</GameButton>
        <GameButton skin="primary" onClick={()=>playStory('tianchuan_jiuqu')}>
          {isStoryCompleted(p,'tianchuan_jiuqu')?'重温 · 碗里有条川':'赴约吃面'}
        </GameButton>
      </>}
    </footer>
    {!seen && <GameButton skin="secondary" fit onClick={()=>playStory('tianchuan')}>继续剧情</GameButton>}
    {syncClient.hasBlockingWrite() && !sync.busy && <ActionStatus>正在自动同步 · {sync.message}</ActionStatus>}
    {error && <ActionStatus role="alert">{error}</ActionStatus>}
  </section>;
}

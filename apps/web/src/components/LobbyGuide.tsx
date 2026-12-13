import { GameButton } from './game/GameButton';
import { useActionNotice } from './game/ActionNotice';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {availableLessons, nextLesson, type GuideModule} from '@xianxia/shared';
import {useGameStore} from '../stores/gameStore';
import {syncClient} from '../services/syncClient';
import {storyDirector} from '../services/storyDirector';
import './lobby-guide.css';

const lessons: Record<GuideModule, [string,string,string]> = {
  roots: ['灵根','你方才摸到的那缕气，便是你的先天亲和。打开灵根，可查看命格，用灵气滋养五行。','icons/quick_root.png'],
  skills: ['功法','还记得老人给你的三篇口诀吗？把主动功法排进配招，遇敌时便会依次施展。','landmarks/hall_landmark_gongfa.webp'],
  inventory: ['内视','闭上眼，看看自己的气血、攻防和身上穿戴的装备。打不过对手时，先来这里找原因。','icons/quick_neishi.png'],
  bag: ['纳戒','伸手摸一摸指间的戒子。路上捡到的丹药、材料和装备，都收在这里。','icons/quick_inventory.png'],
  cave: ['洞府','在山间安个家吧。打理洞府，安排人手采集，聚灵阵能为修行积攒灵气。','landmarks/hall_landmark_cave.webp'],
  market: ['坊市','手头有了灵石，就去坊市看看。先看清价签和用途，留些盘缠再出门。','icons/quick_market.png'],
  map: ['地图','山下传来三声急鼓。若竹今日要去天川送药，咱们去主城看看！十关历练中，我会陪你学会战斗。','landmarks/hall_landmark_map.webp'],
  sect: ['师门','气走周天，已入练气。六派各有所长，拜师前先看看他们的传承与入门条件。','landmarks/hall_landmark_sect.webp'],
  beasts: ['灵兽','练气之后，便能感知灵兽的气息。去灵兽苑看看如何结契，记得安排出战。','icons/quick_beast.png'],
  friends: ['道友','你看，若竹送来的回信！有了第一位道友，便能在这里翻看你们的相识经历。','icons/quick_bestiary.png'],
};
export function LobbyGuide({visit}: {visit: (id: GuideModule)=>void}) {
  const p = useGameStore(s=>s.player);
  const lesson = nextLesson(p);
  const story = useSyncExternalStore(storyDirector.subscribe, storyDirector.current);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [paused,setPaused]=useState(false);
  const [,setError]=useActionNotice('', 'cinnabar');
  const ref=useRef<HTMLDialogElement>(null);
  const open=!!lesson && !paused && !story;
  useEffect(()=>{
    const dialog=ref.current;
    if (!dialog || !open) return;
    dialog.showModal();
    return ()=>dialog.close();
  },[open]);
  if (!lesson || story) return null;
  const [title, text, icon]=lessons[lesson];
  const eligible=availableLessons(p);
  const remaining=eligible.filter(id=>!p.mapProgress.lessons?.includes(id)).length;
  const unlock=(go:boolean)=>{
    const result=useGameStore.getState().mapAction({type:'lesson',module:lesson});
    if (!result.ok) {setError(result.message);return;}
    setError('');
    void syncClient.syncNow();
    if (go) visit(lesson);
  };
  if (paused) return <GameButton skin="custom" className="guide-resume" onClick={()=>setPaused(false)}>天机指引 · {title}</GameButton>;
  return <dialog className="guide-sheet" aria-labelledby="guide-name" ref={ref}
    onCancel={e=>{e.preventDefault();setPaused(true);}}>
    <div className="guide-inner">
      <header><span>天机指引</span><span>{eligible.length-remaining+1} / {eligible.length}</span></header>
      <div className="guide-art">
        <img className="guide-sprite" src="/assets/system/sprite_talk.webp" alt="天机精灵"/>
        <img className="guide-icon" src={'/assets/lobby_v2/'+icon} alt=""/>
      </div>
      <section aria-live="polite">
        <h2 id="guide-name">{title}</h2>
        <p>{text}</p>
      </section>
      <footer>
        <GameButton skin="custom" onClick={()=>setPaused(true)}>稍后</GameButton>
        <GameButton skin="custom" disabled={sync.busy} onClick={()=>unlock(true)}>前往{title}</GameButton>
        <GameButton skin="custom" disabled={sync.busy} className="guide-next" onClick={()=>unlock(false)}>{remaining>1?'解锁并继续':'解锁并完成'}</GameButton>
      </footer>
    </div>
  </dialog>;
}

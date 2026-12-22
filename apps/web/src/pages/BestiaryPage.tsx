import { GameSearch, GameSelect } from '../components/game/GameFields';
import { GameButton } from '../components/game/GameButton';
import { ScrollArea, useGridSize } from '../components/phone/PhonePages';
import {useEffect,useMemo,useRef,useState,type Ref} from 'react';
import {SAND_YIELD,BESTIARY,BESTIARY_PROGRESS_RULES,CHUANGUO_BESTIARY_IDS,getBestiaryDropSources,getItemConfig,getMonsterAbility,MONSTER_ABILITIES,
  type MonsterEntry,type BestiaryDropSource} from '@xianxia/shared';
import {useGameStore} from '../stores/gameStore';
import {ScrollModal,SealButton} from '../components/game';
import {ItemName,ItemGradeFrame,RealmLabel} from '../components/game/RealmGrade';
import {formatGameNumber} from '../utils/formatNumber';
import './bestiary.css';

const portrait=(id:string)=>`/assets/monsters/battle/${id}.webp`;
const range=(min:number,max:number)=>min===max?formatGameNumber(min):`${formatGameNumber(min)}–${formatGameNumber(max)}`;
const chance=(bp:number)=>`${bp/100}%`;
const REALM_IDS=['qi','foundation','jindan','yuanying'] as const;

function DropList({source}:{source:BestiaryDropSource}){
  const multiplier=source.kind==='boss'?SAND_YIELD.boss:1;
  return <>
    <p className="bestiary-stones"><span>灵石</span><strong>{range(source.spiritStoneMin,source.spiritStoneMax)}</strong><small>{source.kind==='boss'?'守关保证奖励':'基础区间'}</small></p>
    <ul className="bestiary-drops" aria-label="可能掉落的物品">
      {source.items.map(item=><li key={item.itemId}>
        <ItemGradeFrame itemId={item.itemId} className="bestiary-drop-icon"><img src={getItemConfig(item.itemId)?.icon} alt="" loading="lazy"/></ItemGradeFrame>
        <span><ItemName itemId={item.itemId}/><small>×{range(item.min,item.max)}</small></span><b>{chance(item.chanceBp)}</b>
      </li>)}
    </ul>
    {source.sand.length>0&&<p className="bestiary-help">另得 {source.sand.map((id,i)=><span key={id}>{i?' 或 ':''}<ItemName itemId={id}/></span>)} ×{range(SAND_YIELD.min*multiplier,SAND_YIELD.max*multiplier)}，两系等概率。</p>}
    {source.equipment&&source.equipment.chanceBp>0&&<section className="bestiary-equipment" aria-label="装备掉落">
      <h5>装备机会 <span>{chance(source.equipment.chanceBp)} · 命中后选一件</span></h5>
      <ul>{source.equipment.itemIds.map(id=><li key={id}><ItemGradeFrame itemId={id} className="bestiary-drop-icon"><img src={getItemConfig(id)?.icon} alt="" loading="lazy"/></ItemGradeFrame><ItemName itemId={id}/></li>)}</ul>
    </section>}
  </>;
}
function CreatureDetail({monster,onMap}:{monster:MonsterEntry;onMap:()=>void}){
  const sources=useMemo(()=>getBestiaryDropSources(monster.id),[monster.id]);
  const [sourceId,setSourceId]=useState('');
  const source=sources.find(s=>s.id===sourceId)??sources[0];
  const ability=getMonsterAbility(monster.id);
  return <article className="bestiary-detail" aria-label={`${monster.name}详细记录`}>
    <header className="bestiary-identity">
      <div><h3>{monster.name}</h3>
        <p className="bestiary-tags"><span><RealmLabel realmId={monster.realm}/></span><span>{BESTIARY.labels.category[monster.category]}</span><span>{BESTIARY.labels.role[monster.role]}</span></p>
        <p className="bestiary-habitat"><span>栖地</span>{monster.habitat}</p>
      </div>
      <img src={portrait(monster.id)} alt={monster.name}/>
    </header>
    <section className="bestiary-story"><h4>异闻</h4><p>{monster.lore}</p></section>
    <section className="bestiary-signature"><h4>招牌神通</h4><h5>{monster.signature.name}</h5><p>{monster.signature.effect}</p>
      <small>{ability?.mode==='passive'?'被动神通 · 每场一次':`${ability?.mode==='charge'?'蓄力 · 下次自身行动释放':'主动神通'} · 冷却${ability?.cooldown??MONSTER_ABILITIES.rules.tiers.normal.cooldown}次自身行动`}</small>
    </section>
    <section className="bestiary-loot"><h4>可能掉落</h4>
      {source?<>
        <label className="bestiary-source">出现来源<GameSelect aria-label="掉落来源" value={source.id} onChange={setSourceId}
      options={sources.map(s=>({value:s.id,label:s.realmName+' · '+(s.kind==='boss'?'守关':'常规遭遇')}))} /></label>
        <DropList source={source}/>
        <p className="bestiary-help">{source.kind==='boss'?'以上为守关保证奖励。':'以上为秘境基础掉落，路口会调整几率与数量。'}</p>
      </>:<p className="bestiary-help">暂无秘境掉落记录。</p>}
    </section>
    <SealButton variant="jade" className="bestiary-map-button" onClick={onMap}>前往山河舆图</SealButton>
  </article>;
}

export function BestiaryPage({backRef}:{backRef:Ref<HTMLButtonElement>}){
  const knownKey=useGameStore(s=>(s.player.bestiary?.seenIds??[]).join('/'));
  const setTab=useGameStore(s=>s.setActiveTab);
  const known=useMemo(()=>new Set(knownKey.split('/').filter(Boolean)),[knownKey]);
  const [scope,setScope]=useState('all'),[realm,setRealm]=useState('all'),[category,setCategory]=useState('all'),[status,setStatus]=useState('all'),[query,setQuery]=useState(''),[page,setPage]=useState(0);
  const [selected,setSelected]=useState<string|null>(null),[open,setOpen]=useState(false);
  const activeCard=useRef<HTMLButtonElement|null>(null);
  const currentIds=useMemo(()=>new Set(CHUANGUO_BESTIARY_IDS),[]);
  const pool=useMemo(()=>BESTIARY.monsters.filter(m=>scope==='all'||currentIds.has(m.id)),[scope,currentIds]);
  const filtered=useMemo(()=>{
    const text=query.trim().toLocaleLowerCase();
    return pool.filter(m=>(realm==='all'||m.realm===realm)&&(category==='all'||m.category===category)&&
      (status==='all'||known.has(m.id)===(status==='seen'))&&(!text||(known.has(m.id)&&[m.name,m.habitat,m.signature.name,m.lore].join(' ').toLocaleLowerCase().includes(text))))
      .sort((a,b)=>Number(known.has(b.id))-Number(known.has(a.id))||a.no-b.no);
  },[pool,realm,category,status,query,known]);
  const {ref,size}=useGridSize(122,3);
  const perPage=Math.min(size,BESTIARY_PROGRESS_RULES.pageSize);
  const pages=Math.max(1,Math.ceil(filtered.length/perPage));
  const currentPage=Math.min(page,pages-1);
  const visible=filtered.slice(currentPage*perPage,(currentPage+1)*perPage);
  const chosen=filtered.find(m=>m.id===selected&&known.has(m.id))??filtered.find(m=>known.has(m.id));
  const totalKnown=pool.filter(m=>known.has(m.id)).length;
  useEffect(()=>{const media=window.matchMedia('(max-width: 899px)');const resize=()=>{if(!media.matches)setOpen(false);};media.addEventListener('change',resize);return()=>media.removeEventListener('change',resize);},[]);
  useEffect(()=>{if(!chosen)setOpen(false);},[chosen]);
  const update=(callback:()=>void)=>{callback();setPage(0);};
  const show=(monster:MonsterEntry,button:HTMLButtonElement)=>{
    setSelected(monster.id);activeCard.current=button;if(window.matchMedia('(max-width: 899px)').matches)setOpen(true);
  };
  const onMap=()=>{setOpen(false);setTab('map');};
  return <div className="bestiary-page">
    <header className="bestiary-header">
      <GameButton skin="custom" className="bestiary-back" aria-label="返回内视" ref={backRef} onClick={()=>setTab('inventory')}><span aria-hidden="true">←</span><span>返回内视</span></GameButton>
      <div className="bestiary-title"><h2>异闻录</h2><p>妖兽图鉴</p></div>
      <div className="bestiary-progress" aria-label="图鉴收录进度"><span>已识 <strong>{totalKnown}<small> / {pool.length}</small></strong></span>
        <GameSelect aria-label="图录篇章" value={scope} onChange={v=>update(()=>setScope(v))} options={[{value:'chuanguo',label:'川国篇'},{value:'all',label:'全部图录'}]} />
      </div>
    </header>
    <div className="bestiary-toolbar">
      <label className="bestiary-search"><span className="sr-only">搜索已遇生灵、神通或栖地</span><GameSearch value={query} onChange={e=>update(()=>setQuery(e.target.value))} placeholder="生灵、神通、栖地"/></label>
      <label className="bestiary-category"><span className="sr-only">生灵类别</span><GameSelect aria-label="生灵类别" value={category} onChange={v=>update(()=>setCategory(v))}
      options={[{value:'all',label:'全部类别'},...Object.entries(BESTIARY.labels.category).map(([value,label])=>({value,label}))]} /></label>
    </div>
    <div className="bestiary-filters">
      <div className="bestiary-filter-group" role="group" aria-label="境界筛选">{[['all','全部'],...REALM_IDS.map(id=>[id,BESTIARY.labels.realm[id]])].map(([id,label])=><GameButton skin="tab" fit key={id} aria-pressed={realm===id} onClick={()=>update(()=>setRealm(id))}>{label}</GameButton>)}</div>
      <div className="bestiary-filter-group" role="group" aria-label="解锁筛选">{[['all','全部'],['seen','已解锁'],['unseen','未解锁']].map(([id,label])=><GameButton skin="tab" fit key={id} aria-pressed={status===id} onClick={()=>update(()=>setStatus(id))}>{label}</GameButton>)}</div>
    </div>
    <div className="bestiary-workspace">
      <section className="bestiary-collection" aria-label="生灵图录">
        <p className="bestiary-results" aria-live="polite">{query?'搜索结果':'本卷图录'} {filtered.length} 种{!totalKnown&&' · 历练遇见后自动解锁'}</p>
        <div className="bestiary-window" ref={ref}>{filtered.length?<ul className="bestiary-grid">{visible.map(m=><li key={m.id}>
          {known.has(m.id)?<GameButton skin="custom" className={`bestiary-card${chosen?.id===m.id?' is-selected':''}`} aria-label={`查看${m.name}`} aria-pressed={chosen?.id===m.id} onClick={e=>show(m,e.currentTarget)}>
            <img src={portrait(m.id)} alt="" loading="lazy"/><h3>{m.name}</h3><p>{BESTIARY.labels.category[m.category]} · <RealmLabel realmId={m.realm}/></p>
          </GameButton>:<div className="bestiary-card is-locked" aria-label="尚未相逢"><div className="bestiary-seal" aria-hidden="true"><span>未遇</span></div><h3>？？？</h3><p>尚未相逢</p></div>}
        </li>)}</ul>:<div className="bestiary-empty"><h3>未有相应记录</h3><p>调整筛选条件，或继续历练，收录更多生灵。</p><GameButton skin="secondary" fit onClick={()=>{setQuery('');setCategory('all');setRealm('all');setStatus('all');setPage(0);}}>清除筛选</GameButton></div>}</div>
        <nav className="bestiary-pagination" aria-label="图录分页"><GameButton skin="secondary" fit disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>上一页</GameButton><span>第 {currentPage+1} / {pages} 页</span><GameButton skin="secondary" fit disabled={currentPage>=pages-1} onClick={()=>setPage(currentPage+1)}>下一页</GameButton></nav>
      </section>
      <aside className="bestiary-inspector" aria-label="生灵详情"><ScrollArea label="生灵详情" key={chosen?.id}>{chosen?<CreatureDetail monster={chosen} onMap={onMap}/>:<div className="bestiary-unwritten"><div className="bestiary-seal" aria-hidden="true"><span>待录</span></div><h3>山野见闻，待君亲历</h3><p>在秘境交战或通关后的历练中遇见生灵，会自动记入此卷。</p><p>旧档会按已过段落、通关记录补录旧版生灵；云端还会补入历史战报中的实际见闻。</p><SealButton onClick={onMap}>前往山河舆图</SealButton></div>}</ScrollArea></aside>
    </div>
    <ScrollModal open={open&&!!chosen} title="生灵详情" closeLabel="关闭详情" closePosition="top-right" className="bestiary-modal" titleAdornment={<GameButton skin="custom" className="bestiary-sheet-close" aria-label="关闭详情" onClick={()=>setOpen(false)}>×</GameButton>} onClose={()=>setOpen(false)} restoreFocus={()=>activeCard.current?.focus()} focusTitle>
      {chosen&&<CreatureDetail monster={chosen} onMap={onMap}/>}
    </ScrollModal>
  </div>;
}

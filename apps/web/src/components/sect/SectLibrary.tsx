import { BookEffects } from '../gongfa/GongfaEffects';
import { GameButton } from '../game/GameButton';
import {ArtifactSectEntry} from '../neishi/ArtifactWorkshop';
import { PhonePages } from '../phone/PhonePages';
import {useState,useSyncExternalStore} from 'react';
import {getSectLibraryCatalogue,getItemConfig,getSectShopOffer,getLearnedGongfa,REALMS,SECT_RANKS,type PlayerState,type SectConfig} from '@xianxia/shared';
import {useGameStore,type SectCommand} from '../../stores/gameStore';
import {syncClient} from '../../services/syncClient';
import {GongfaArtwork} from '../gongfa/GongfaArtwork';
import {ItemName,ItemGrade,RealmLabel} from '../game/RealmGrade';
import {GameNumber,SealButton,ScrollModal} from '../game';
import './sect-library.css';
const categories:Record<string,string>={all:'全部',origin:'本源',attack:'攻击',defense:'防御',misc:'杂录'};
export function SectLibrary({player,sect,run}:{player:PlayerState;sect:SectConfig;run:(command:SectCommand)=>void}) {
 const catalogue=getSectLibraryCatalogue(player,sect);
 const [realm,setRealm]=useState<string|null>(null),[category,setCategory]=useState('all'),[selected,setSelected]=useState(''),[detailOpen,setDetailOpen]=useState(false),[confirm,setConfirm]=useState<string|null>(null);
 const pending=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot).pending>0;
 const openLoadout=useGameStore(s=>s.openSkillLoadout),setTab=useGameStore(s=>s.setActiveTab);
 const groups=[...REALMS.map(x=>x.id),'common'].filter(id=>catalogue.some(x=>(x.realmId??'common')===id));
 const activeRealm=groups.includes(realm??'')?realm:groups[0];
 const inRealm=catalogue.filter(x=>(x.realmId??'common')===activeRealm);
 const filters=['all',...['origin','attack','defense','misc'].filter(id=>inRealm.some(x=>(x.skill?.category??'misc')===id))];
 const activeCategory=filters.includes(category)?category:'all';
 const visible=inRealm.filter(x=>activeCategory==='all'||(x.skill?.category??'misc')===activeCategory);
 const current=visible.find(x=>x.itemId===selected)??visible[0];
 const skill=current?.skill,item=current&&getItemConfig(current.itemId),learned=skill&&getLearnedGongfa(player,skill.id),offer=current&&getSectShopOffer(player,sect.id,current.itemId);
 const held=current&&player.inventory.some(x=>x.itemId===current.itemId);
 const confirmation=catalogue.find(x=>x.itemId===confirm),confirmationOffer=confirmation&&getSectShopOffer(player,sect.id,confirmation.itemId);
 const detail=item&&current?<>
  <header><h3><ItemName itemId={item.id}>{skill?.name??item.name}</ItemName></h3><p>{categories[skill?.category??'misc']} {skill&&<ItemGrade itemId={item.id}/>}</p></header>
  {skill?<GongfaArtwork className="library-book-main" skillId={skill.id} size="main"/>:<img className="library-book-main" src={item.icon} alt=""/>}
  {skill && <BookEffects skill={skill} player={player} />}
  <p className="library-description">{skill?.intro??item.description}</p>
  <dl className="library-facts"><div><dt>参悟境界</dt><dd>{current.realmId?<RealmLabel realmId={current.realmId}/>: '通用'}</dd></div>
   {learned?<div><dt>研习进度</dt><dd>已习得 <GameNumber value={learned.row.level}/> 层</dd></div>:offer&&<div><dt>所需贡献</dt><dd><GameNumber value={offer.price}/> / 持有 <GameNumber value={player.sect.contribution}/></dd></div>}
  </dl>
  <div className="library-actions">{learned?<SealButton onClick={()=>openLoadout(skill?.id)}>前往功法配招</SealButton>:held?<SealButton onClick={()=>setTab('inventory')}>前往纳戒研习</SealButton>:offer?<><SealButton disabled={!offer.affordable||pending} onClick={()=>setConfirm(item.id)}>{skill?'兑换入纳戒':'兑换配方'}</SealButton><small>{offer.rankRequired?`${SECT_RANKS[offer.goods.minRank].name}解锁`:offer.price>player.sect.contribution?'宗门贡献不足':skill?'兑换后于纳戒研习':'兑换后收入纳戒'}</small></>:<small>入门时直接传授</small>}
   {item.exclusiveSectId&&<small className="library-exclusive">本门专属传承 · 叛门收回</small>}
  </div>
 </>:<p className="library-empty">暂无可阅典籍。</p>;
 return <div className="library-layout">
  <section className="library-catalogue" aria-label="藏书目录">
   <header className="library-catalogue-heading"><h2>{activeRealm==='common'?'通用杂录':`${REALMS.find(x=>x.id===activeRealm)?.name??''}典藏`}</h2>{groups.length>1&&<nav aria-label="典籍境界">{groups.map(id=><GameButton skin="tab" fit key={id} aria-pressed={activeRealm===id} onClick={()=>{setRealm(id);setSelected('');setCategory('all');}}>{id==='common'?'通用':REALMS.find(x=>x.id===id)?.name}</GameButton>)}</nav>}</header>
   <nav className="library-filters" aria-label="典籍类别">{filters.map(id=><GameButton skin="tab" fit key={id} aria-pressed={activeCategory===id} onClick={()=>{setCategory(id);setSelected('');}}>{categories[id]}</GameButton>)}<ArtifactSectEntry/></nav>
   <PhonePages label="目录" key={activeRealm+activeCategory}><div className="library-cards" role="list" aria-label="藏书目录">{visible.map(entry=>{const def=getItemConfig(entry.itemId)!,known=entry.skill&&getLearnedGongfa(player,entry.skill.id),owned=player.inventory.some(x=>x.itemId===entry.itemId),quote=getSectShopOffer(player,sect.id,entry.itemId);return <GameButton skin="custom" key={entry.itemId} className="library-book-card" aria-pressed={current?.itemId===entry.itemId} onClick={()=>{setSelected(entry.itemId);if(window.matchMedia('(max-width: 760px)').matches)setDetailOpen(true);}}>
    {entry.skill?<GongfaArtwork skillId={entry.skill.id} size="thumb"/>:<img src={def.icon} alt=""/>}<span><strong><ItemName itemId={entry.itemId}>{entry.skill?.name??def.name}</ItemName></strong><small>{categories[entry.skill?.category??'misc']} · {known?'已习得':owned?'纳戒已藏':quote?.rankRequired?`${SECT_RANKS[quote.goods.minRank].name}解锁`:quote?<><GameNumber value={quote.price}/> 贡献</>:'入门传授'}</small></span>
   </GameButton>;})}</div></PhonePages>{!visible.length&&<p className="library-empty">当前境界暂无可阅典籍。</p>}
  </section>
  <section className="library-detail" aria-label="典籍详情">{detail}</section>
  <ScrollModal open={detailOpen&&!!current} title="典籍详情" className="library-mobile-detail" onClose={()=>setDetailOpen(false)} closePosition="top-right">{detail}</ScrollModal>
  <ScrollModal open={!!confirmation} title="确认兑换" onClose={()=>setConfirm(null)} closeLabel="再想想">{confirmation&&confirmationOffer&&<><p><ItemName itemId={confirmation.itemId}/></p><p>消耗 <GameNumber value={confirmationOffer.price}/> 贡献，秘籍收入纳戒。</p><SealButton disabled={!confirmationOffer.affordable||pending} onClick={()=>{run({type:'buy',sectId:sect.id,itemId:confirmation.itemId});setConfirm(null);}}>确认兑换</SealButton></>}</ScrollModal>
 </div>;
}

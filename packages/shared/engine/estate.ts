import {runSoul} from './soul';
import {runGarden,gardenSeedKnown} from './garden';
import {runVisit} from './visitors';
import type {PlayerState} from '../types/player';
import type {BattleSeed} from '../types/combat';
import {cropTime,estateIntent,estates,type Dew,type Estate,type EstateIntent} from '../types/estate';
import {clonePlayerState} from './state';
import {runAuction} from './auction';
import {canViewRealmGoods} from './shopVisibility';
import {moduleUnlocked} from './guide';
import {resourceUnits,unitsToMicros as micro} from './precision';
import {runPuppet} from './puppet';
const fields=['forest','farm','mine','garden'] as const;
const materials=['wood','iron','herb'] as const;
export function getEstate(p:PlayerState):Estate {
  return p.estate??{revision:0,rank:0,name:'',site:'east',paid:null,outbid:null,placedAt:null,
    order:null,planted:false,growing:null,dew:null,elapsed:0};
}
export function estateNeeds(p:PlayerState){
  const s=getEstate(p),next=estates[s.rank+1];
  if(!next)return [];
  const missing=[];
  if(!canViewRealmGoods(p,next.realm))missing.push(s.rank?'筑基':'练气');
  if(fields.some(id=>p.caveFacilityLevels[id]<next.level))missing.push('田林矿药各达'+next.level+'级');
  if(p.caveFacilityLevels.vein<1)missing.push('灵脉1级');
  if(p.spiritArrayLevel<next.array)missing.push('阵达'+next.array+'重');
  if(s.rank&&!s.paid)missing.push('聚灵地母石');
  materials.forEach((id,i)=>{
    const lack=next[id]-Math.floor(resourceUnits(p.resources[id]));
    if(lack>0)missing.push(['木','铁','草'][i]+lack);
  });
  return missing;
}
export function canBid(p:PlayerState){
  const s=getEstate(p);
  return s.rank===1&&!s.paid&&canViewRealmGoods(p,'foundation');
}
export function canPlant(p:PlayerState,id:Dew){
  if(p.estate?.rank!==2)return false;
  return gardenSeedKnown(p,id);
}
export function matureEstate(next:PlayerState,ms:number){
  const s=next.estate;
  // Orders issued before the puppet workshop opened are no longer payable.
  if(s?.order){s.order=null;delete s.report;}
  if(!s?.growing||s.dew)return;
  s.elapsed=Math.min(cropTime(s.growing),s.elapsed+ms);
}

export function executeEstate(p:PlayerState,input:EstateIntent,revision:number,seed:BattleSeed){
  const reject=(reason:string)=>({ok:false,nextState:p,reason});
  const parsed=estateIntent.safeParse(input);
  const refining=parsed.data?.type==='puppet'&&parsed.data.action.op==='refine';
  if(!parsed.success||(!refining&&p.qiV2?.balanceVersion!==2)||(parsed.data.type!=='soul'&&!moduleUnlocked(p,'cave'))||revision!==getEstate(p).revision)return reject('estate_changed');
  let next=clonePlayerState(p);
  const s=getEstate(next),a=parsed.data;
  next.estate=s;
  s.revision++;
  if(a.type==='visit'){
    const result=runVisit(next,a,seed);
    if(typeof result==='string')return reject(result);
    return {ok:true,nextState:result.state,detail:{revision:s.revision,paid:s.paid,rank:s.rank,...(result.guestReport?{guestReport:result.guestReport}:{})}};
  }
  switch(a.type){
    case 'soul':{
      const error=runSoul(next,a.action);
      if(error)return reject(error);
      break;
    }
    case 'garden':{
      const result=runGarden(next,a.action);
      if(typeof result==='string')return reject(result);
      next=result;
      break;
    }
    case 'puppet':{
      const result=runPuppet(next,a.action);
      if(typeof result==='string')return reject(result);
      next=result;
      break;
    }
    case 'auction':{
      const result=runAuction(next,a,seed);
      if(typeof result==='string')return reject(result);
      next=result;
      break;
    }
    case 'promote':
      if(a.rank!==s.rank+1||estateNeeds(p).length)return reject('estate_requirements');
      for(const id of materials)next.resources[id]-=micro(estates[a.rank][id]);
      s.rank=a.rank;s.site=a.site;s.name=a.name;
      if(a.rank===2)s.placedAt=p.age;
      break;
    case 'rename':
      if(!s.rank)return reject('estate_requirements');
      s.name=a.name;s.site=a.site;break;
    case 'plant':
      if(s.garden||!['lingzhi','sunflower','ginseng','ancient'].includes(a.crop)||!canPlant(p,a.crop)||s.growing||s.dew)return reject('estate_plot_busy');
      s.growing=a.crop;
      // The stone comes with one mature starter. Only the two common plants qualify.
      s.elapsed=!s.planted&&(a.crop==='lingzhi'||a.crop==='sunflower')?cropTime(a.crop):0;
      s.planted=true;
      break;
    case 'harvest':
      if(!s.growing||s.elapsed<cropTime(s.growing))return reject('estate_unripe');
      s.dew=s.growing;s.growing=null;s.elapsed=0;
      break;
    case 'discard':
      if(s.dew!==a.dew)return reject('estate_changed');
      s.dew=null;s.elapsed=0;break;
  }
  return {ok:true,nextState:next,detail:{revision:s.revision,paid:s.paid,rank:s.rank}};
}

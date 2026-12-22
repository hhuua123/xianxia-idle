import {useState} from 'react';
import {MAP_CONFIG,createInitialPlayerState,executeDailyRealm,applyDailyStaminaReset,unitsToMicros,type DailyRealmCommand,type DailyRealmId} from '@xianxia/shared';
import {SecretRealmsView} from '../components/secret-realms/SecretRealms';
import {ScrollAtlas} from '../components/map/ScrollAtlas';
import '../pages/atlas.css';
export default function SecretRealmsPreview(){
 const query=new URLSearchParams(location.search),mode=query.get('secretRealmsPreview');
 const [player,setPlayer]=useState(()=>{let p=createInitialPlayerState();p.realm={...p.realm,realmId:'yuanying',periodIndex:0,layer:1};p=applyDailyStaminaReset(p,100);p.resources.spiritStone=unitsToMicros(5000);p.immortalFate=5;p.resources.wood=unitsToMicros(100000);p.resources.iron=unitsToMicros(100000);p.mapProgress.currentMapNodeId='chiyandangu';if(mode==='entrance')for(const progress of Object.values(p.mapProgress.realms).slice(0,6)){progress.exploration=MAP_CONFIG.explorationMax;progress.bossDefeated=true;}return p;});
 const run=async(c:DailyRealmCommand)=>{const r=executeDailyRealm(player,c,{keyLow:12,keyHigh:34});if(!r.ok)return {error:r.reason};setPlayer(r.nextState);return {receipt:r.detail};};
 const [atlas,setAtlas]=useState(mode==='entrance');
 if(atlas)return <div style={{height:'calc(100dvh - 24px)',margin:12,display:'grid'}}><ScrollAtlas player={player} selected="chiyandangu" onSelect={()=>{}} onDailyRealms={()=>setAtlas(false)}/></div>;
 return <div style={{height:'calc(100dvh - 24px)',margin:12}}><SecretRealmsView player={player} run={run} initialId={['ice','fire','dragon','shadow','sha','fu','tower'].includes(mode??'')?mode as DailyRealmId:null} onBack={()=>location.assign('?secretRealmsPreview=map')}/></div>;
}

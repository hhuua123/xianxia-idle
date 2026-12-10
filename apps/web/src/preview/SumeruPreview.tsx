import { useState } from 'react';
import { createInitialPlayerState, executeSumeru, PET_SPECIES, newPetV3Progress, type PetInstance, type SumeruCommand } from '@xianxia/shared';
import { SumeruSanctuary } from '../components/sumeru/SumeruSanctuary';
export function previewSumeruPlayer() {
  const p=createInitialPlayerState();
  p.realm={...p.realm,realmId:'yuanying',periodIndex:0,layer:1};
  const owned:PetInstance[]=PET_SPECIES.map((speciesId,i)=>({petId:i+1,speciesId,nickname:['青狼','灵蛇','山猿','山君','玄龟','青鹏'][i],bloodStage:3,periodIndex:0,progress:0,blood:0,paidEssence:0,aptitudes:{attack:0,health:0,accuracy:0,crit:0,physicalResist:0,magicResist:0},king:false,emperor:false,locked:false,v3:{...newPetV3Progress(3,()=>.5),node:100}}));
  const selection=new URLSearchParams(location.search).get('sumeruPets');
  if(selection==='snake')owned.splice(0,owned.length,owned.find(p=>p.speciesId==='snake')!);
  p.pets={owned,nextPetId:7,activePetId:null,pendingStarter:null,codex:[],claims:[],rewardEligible:{king:false,emperor:false},day:{key:0,rewardRealm:null,hunts:0,purchases:{}},pendingHuntWins:0,totalHuntWins:0,actionSerial:0};
  return p;
}
export default function SumeruPreview(){
  const mode=new URLSearchParams(location.search).get('sumeruPreview');
  const [player,setPlayer]=useState(()=>{const p=previewSumeruPlayer();if(mode!=='battle'&&mode!=='result')return p;const start=executeSumeru(p,{type:'start',bossId:'jiao',petIds:[1,5,4,2,3,6].filter(id=>p.pets!.owned.some(pet=>pet.petId===id)),serial:1},{keyLow:11,keyHigh:17},Date.now());if(!start.ok)return p;if(mode==='result'){const finish=executeSumeru(start.nextState,{type:'finish',runId:1,hits:[],elapsedMs:45000},{keyLow:11,keyHigh:17},Date.now()+48000);return finish.ok?finish.nextState:start.nextState;}return start.nextState;});
  const run=async(c:SumeruCommand)=>{const result=executeSumeru(player,c,{keyLow:11,keyHigh:17},Date.now());if(!result.ok)return result.reason;setPlayer(result.nextState);return null;};
  return <main style={{minHeight:'100dvh',background:'#a9aaa0'}}><SumeruSanctuary player={player} now={Date.now} run={run} initialResult={mode==='result'} onClose={()=>location.assign('?sumeruPreview=preparation')}/></main>;
}

import type {PlayerState} from '../types/player';
import {COMBAT_STAT_IDS} from '../types/combat';
import {PET_REALMS,PET_APTITUDES} from '../types/pet';
import {PET_CONFIG} from './petConfig';
import {newPetV3Progress,PET_V3,petV3Qualified} from './petV3';
/** An embedded immutable V2 archive preserves the exact paid source, alongside usable credits. */
export function migratePetsV3(state:PlayerState):PlayerState {
  if(state.petSystemVersion!==2||!state.pets||state.pets.rulesVersion===3)return state;
  const original=state.pets,credits:Record<string,number>={};
  const owned=original.owned.map(p=>{
    const v3=newPetV3Progress(p.bloodStage,()=>0);
    const node=PET_CONFIG.growth.realmNodes.find(x=>x.bloodStage===p.bloodStage&&x.petPeriodIndex===p.periodIndex)!;
    // Legacy stage represents layer 1. Every paid feed maps to at least one whole new layer;
    // round upward so fractional old progress is never discarded. Archive retains its exact fraction.
    v3.node=Math.min(PET_V3.gradeCaps[p.bloodStage-1],PET_V3.realmStarts[p.bloodStage-1]+p.periodIndex*10+(node.feedRequiredToCompleteSegment?Math.ceil(9*p.progress/node.feedRequiredToCompleteSegment):0));
    const ownerIndex=PET_REALMS.findIndex(x=>x===state.realm.realmId);
    const ownerNode=PET_V3.realmStarts[ownerIndex]+10*state.realm.periodIndex+state.realm.layer-1;
    v3.trainingCredits=Math.max(0,v3.node-ownerNode);v3.node=Math.min(v3.node,ownerNode);
    v3.blood=Math.min(p.bloodStage*10,10*(p.bloodStage-1)+5+Math.ceil(p.blood/20));
    for(const id of PET_APTITUDES)v3.multipliers[id]=[9500,11000,13500][p.aptitudes[id]];
    const need=p.emperor?8:p.king?5:0;
    const priority=[...COMBAT_STAT_IDS].sort((a,b)=>PET_V3.speciesWeightsBp[p.speciesId][b]-PET_V3.speciesWeightsBp[p.speciesId][a]);
    for(const id of priority){if(COMBAT_STAT_IDS.filter(x=>v3.multipliers[x]===13500).length>=need)break;v3.multipliers[id]=13500;}
    v3.locks=COMBAT_STAT_IDS.filter(id=>v3.multipliers[id]===13500);
    return {...p,v3,king:petV3Qualified(v3,'king'),emperor:petV3Qualified(v3,'emperor')};
  });
  return {...state,pets:{...original,rulesVersion:3,owned,v2Archive:original.owned.map(p=>({...p,aptitudes:{...p.aptitudes}})),legacyCredits:credits,shopV3:{}}};
}

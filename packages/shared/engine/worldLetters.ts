import {z} from 'zod';
import type {PlayerState} from '../types/player';
import {moduleUnlocked} from './guide';
import {canViewRealmGoods} from './shopVisibility';

// Permanent milestones double as delivery keys. Opening a letter is the only
// write. No polling, random rewards or campaign records for personal news.
export const worldLetterId=z.enum(['courtyard','earthheart','herbalist','travelSeed','ancientSeed']);
export type WorldLetterId=z.infer<typeof worldLetterId>;
const receipts=z.array(worldLetterId).max(worldLetterId.options.length).refine(ids=>new Set(ids).size===ids.length);
export const validWorldMail=(ids:unknown)=>ids===undefined||receipts.safeParse(ids).success;
export function worldLetters(p:PlayerState){
  const rank=p.estate?.rank??0;
  const rows:{id:WorldLetterId;kind:'市井传闻'|'人物来信';sender:string;title:string;body:string;read:boolean;occasion:string}[]=[];
  if(p.qiV2?.balanceVersion!==2||!moduleUnlocked(p,'cave'))return rows;
  function add(id:WorldLetterId,sender:string,occasion:string,title:string,body:string){
    rows.unshift({id,kind:sender==='天川茶肆'?'市井传闻':'人物来信',sender,occasion,title,body,read:!!p.readWorldLetters?.includes(id)});
  }
  if(canViewRealmGoods(p,'qi'))add('courtyard','天川茶肆','初入练气','山中茅舍也能养出灵泉',
    '茶客说，山上的旧茅舍底下藏着一眼泉。把田、林、矿、药四处都修到三级，再立起二重聚灵阵，便能围出一方清幽小院。\n\n回洞府看看，院门前有张筹备清单。');
  if(canViewRealmGoods(p,'foundation'))add('earthheart','天川商盟 · 沈掌柜','筑基之喜','天川拍卖会 · 筑基请柬',
    '道友筑基有成，恭喜！\n\n今日起，请来商盟入席。每日一场，三至六件宝物依次上拍。首次举牌前可一口价取走。\n\n商队带回一块聚灵地母石。此石能养活寻常药园种不出的灵药，连同两味药种，一并送上专拍。\n\n有了清幽小院便可竞拍此石。起价一千五百灵石，最多三千。我给你留着拍位，晚些来也无妨。');
  if(rank===2){
    add('herbalist','采药人 · 阿芷','山庄落成','第一株灵药，我已替你育好',
      '地母石落得好，山泉已经活了。随石带来的两味药里，你挑一株，我替你移栽成株，今日就能采。\n\n缺灵草选凝露芝，缺精魄选赤阳花。药圃里的灵池也开了，泉边还留了一株仙苗，等你去挑。');
    if(p.travel?.recent.length)add('travelSeed','天川茶肆','云游归来','行囊里沾着灵参的种子',
      '走过山路的人常把灵参种子带回来。你的药圃已有洗髓灵参可种，八小时长成，一炉能同时省下灵草和精魄。');
    if(p.mapProgress.realms.zixiaodi?.bossDefeated)add('ancientSeed','采药人 · 阿芷','紫霄古栈','古栈的芝种发芽了',
      '紫霄古栈带回的芝种已经留好。借地母石温养一日，能收一株百年灵芝。长途出门前记得种下。');
  }
  return rows;
}
export function readWorldLetter(p:PlayerState,id:WorldLetterId){
  const letter=worldLetters(p).find(l=>l.id===id);
  if(!letter)return {ok:false,nextState:p,reason:'letter_unavailable'};
  return {ok:true,nextState:letter.read?p:{...p,readWorldLetters:[...p.readWorldLetters??[],id]},detail:{id}};
}

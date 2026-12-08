import {it,expect} from 'vitest';
import {matchesXuanluReceipt,type XuanluCommand} from '../utils/xuanluFeedback';
import type {XuanluReceipt} from '@xianxia/shared';
const sweep:XuanluCommand={type:'xuanluSweep',actionId:6,floors:5,dayKey:100};
const receipt:XuanluReceipt={source:'xuanlu',actionId:6,kind:'sweep',floor:5,dayKey:100,won:true,reward:{spiritStones:0,items:[]},staminaSpent:0,tokensSpent:5};
it('双窗口同actionId但另一窗口挑战成功，不能误认为自己的扫荡已确认',()=>{
 expect(matchesXuanluReceipt({...receipt,kind:'challenge',floor:6,staminaSpent:1,tokensSpent:0},sweep)).toBe(false);
 expect(matchesXuanluReceipt(receipt,sweep)).toBe(true);
});
it('同actionId的不同扫荡层数、日期、来源或旧回执均不能用于结算展示',()=>{
 for(const patch of [{floor:3},{dayKey:99},{source:'tower'},{actionId:5}])expect(matchesXuanluReceipt({...receipt,...patch},sweep)).toBe(false);
});
it('挑战只接收对应层的挑战回执，不能借用扫荡回执',()=>{
 const challenge:XuanluCommand={type:'xuanluChallenge',floor:6,actionId:6};
 expect(matchesXuanluReceipt(receipt,challenge)).toBe(false);
 expect(matchesXuanluReceipt({...receipt,kind:'challenge',floor:6},challenge)).toBe(true);
});

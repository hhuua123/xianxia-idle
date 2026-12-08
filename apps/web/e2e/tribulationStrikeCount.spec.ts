import {test,expect} from '@playwright/test';

// Real Chrome clock and real CSS animation events. Counting labels alone would
// miss the last bolt being replaced by a result that has already arrived.
for (const count of [3,6,9]) for (const success of [true,false]) {
 test(`${count} real bolts finish before ${success?'success':'failure'} reveal`,async({page})=>{
  test.setTimeout(60000);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const mod=await import('@xianxia/shared');const g=('default' in mod?mod.default:mod) as typeof mod;
  const at=Date.now();
  let player=g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),at),at),at,true));
  player.realm={realmId:'qi',periodIndex:count===9?2:0,layer:count===3?1:10,cultivationMicro:'0'};player.lifespan.base=130; player.qiV2!.rootTested=true;
  if(count===9)player=g.addItem(player,'alchemy_foundation_demon',10).nextState;
  const plan=g.getTribulationPlan(player)!;
  player.realm.cultivationMicro=(BigInt(plan.costMicro)*2n).toString();
  player.cultivationV3!.ledger.openingMicro=player.realm.cultivationMicro;
  let devNonce=1;
  while((g.keyedUniform(0x1a2b3c4d,0x5e6f7081,devNonce)<plan.successRate)!==success) devNonce++;
  await page.addInitScript(({player,devNonce})=>localStorage.setItem('xianxia-local-save-v1',JSON.stringify({schemaVersion:9,revision:1,player,devNonce,pendingMs:0,savedAtMs:Date.now()})),{player,devNonce});
  await page.goto('/',{waitUntil:'networkidle'});
  await page.evaluate(()=>{
   document.body.dataset.boltsStarted='0';document.body.dataset.boltsFinished='0';
   for(const [event,key] of [['animationstart','boltsStarted'],['animationend','boltsFinished']])
    document.addEventListener(event,e=>{
     if((e as AnimationEvent).animationName==='tribulation-bolt')
      document.body.dataset[key]=String(Number(document.body.dataset[key])+1);
    });
  });
  await page.getByRole('button',{name:new RegExp('^渡劫(晋层|破境|破关)$')}).click();
  if(count===9)for(let i=0;i<10;i++)await page.locator('.tribulation-pill-picker').filter({hasText:'心魔试炼'}).getByRole('button',{name:'多服一颗心魔丹',exact:true}).click();
  await page.getByRole('button',{name:'确认渡劫',exact:true}).click();
  if(count===9){const demon=page.getByRole('dialog',{name:'心魔试炼',exact:true});await expect(demon).toBeVisible();await demon.getByRole('button',{name:'关闭',exact:true}).click();}
  const process=page.getByRole('dialog',{name:'渡劫天雷',exact:true});
  await expect(process).toBeVisible();
  // The engine has already settled while the player still sees the process.
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player);
  expect(saved.realm).toMatchObject(success?plan.target:{realmId:'qi',periodIndex:player.realm.periodIndex,layer:player.realm.layer});
  expect(saved.tribulation.weaknessRemainingMs>0).toBe(!success);
  const result=page.getByRole('dialog',{name:success?(count===9?'境界晋升':'破境成功'):'渡劫受挫',exact:true});
  await expect(result).toBeVisible({timeout:count * 2000 + 5000});
  await expect(page.locator('body')).toHaveAttribute('data-bolts-started',String(count));
  await expect(page.locator('body')).toHaveAttribute('data-bolts-finished',String(count));
 });
}

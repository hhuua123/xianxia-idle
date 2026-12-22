import { chooseGameOption } from './gameSelect';
import { enterWithPlayer } from './accountHelpers';
import {test,expect,type Page} from '@playwright/test';
import * as shared from '@xianxia/shared';
import {navigateTo} from './lobbyHelpers';
const g=('default' in shared?shared.default:shared) as typeof shared;
function fixture(){let p=g.createInitialPlayerState();p.realm={...p.realm,realmId:'jindan',periodIndex:0,layer:10};p.lifespan.base=g.getRealmConfig('jindan').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p=g.migrateQiEconomyV2(g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,0),1),2),3,true);p=g.applyDailyStaminaReset(p,g.getMapDayKey(Math.floor(Date.now()/1000)));p.spiritArrayLevel=40;p.spiritQi=g.getSpiritArrayLevel(40,2).poolCapacity;p.resources.spiritStone=g.unitsToMicros(20000000);const a=g.executePetAction(p,g.createPetAction(p,{type:'starter',speciesId:'wolf'}),{},{keyLow:4,keyHigh:9});if(!a.ok)throw Error(a.reason);p=a.nextState;const pet=p.pets!.owned[0];pet.v3!.node=58;pet.v3!.blood=9;for(const id of g.COMBAT_STAT_IDS.slice(0,8))pet.v3!.multipliers[id]=13500;pet.v3!.locks=[...g.COMBAT_STAT_IDS.slice(0,8)];pet.king=true;pet.emperor=true;p.pets!.activePetId=null;for(const [id,n] of Object.entries({pet_marrow:30,pet_protect_king:1,pet_potential:200,pet_blood_wolf_wisp:20,pet_blood_wolf_drop:2,alchemy_foundation_pet:20,alchemy_jindan_pet:20})){p=g.addItem(p,id,n).nextState;}if(!g.validPlayerSaveState(p))throw Error('invalid fixture');return p;}
async function boot(page:Page,p:shared.PlayerState,width:number,legacy=false){expect(g.validPlayerSaveState(p)).toBe(true);await page.setViewportSize({width,height:900});
  if (p.qiV2) p.qiV2.rootTested = true;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  await enterWithPlayer(page, p);await expect(page.getByText('临时进度 · 不保存',{exact:true})).toHaveCount(0);await navigateTo(page,'灵兽');if(!legacy)await expect(page.locator('.pet-v3').first()).toBeVisible();}
async function saved(page:Page){return page.evaluate(async()=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path) as typeof import('../src/stores/gameStore');return useGameStore.getState().player;});}
for(const width of [375,1280])test(`灵兽完整培养及安全解灵 ${width}`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await boot(page,fixture(),width);await expect.poll(async()=>page.locator('.pet-potential-aura').evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBe(384);await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/${width}-头像总览.png`,animations:'disabled'});
 await expect(page.locator('.pet-roster-empty')).toHaveCount(5);
 const roster=await page.locator('.pet-roster').boundingBox(),hero=await page.locator('.pet-hero').boundingBox(),growth=await page.locator(width===375?'.pv-dock':'.pv-growth').boundingBox();
 expect(roster&&hero&&growth).toBeTruthy();
 if(width>=1280){expect(roster!.x+roster!.width).toBeLessThanOrEqual(hero!.x);expect(hero!.x+hero!.width).toBeLessThanOrEqual(growth!.x);}else{expect(roster!.y+roster!.height).toBeLessThanOrEqual(hero!.y);expect(hero!.y+hero!.height).toBeLessThanOrEqual(growth!.y);}
 for(const tab of ['修炼','洗练']){await test.step(`切换${tab}`,async()=>{await page.getByRole('button',{name:tab,exact:true}).click();});await expect(page.locator('.pv-growth')).not.toContainText('倍数');if(width===375&&tab==='洗练'){await expect(page.locator('.pv-refine-heading')).toBeInViewport({ratio:1});await expect(page.locator('.pv-pity')).toBeInViewport({ratio:1});await expect(page.getByRole('button',{name:'自动洗练',exact:true})).toBeInViewport({ratio:1});expect((await page.locator('.pv-refine-heading').boundingBox())!.y).toBeGreaterThanOrEqual((await page.locator('.phone-panel .scroll-modal-title').boundingBox())!.y+(await page.locator('.phone-panel .scroll-modal-title').boundingBox())!.height);}expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/${width}-${tab}.png`,fullPage:true,animations:'disabled',timeout:10000});if(width===375){await page.locator('.pv-growth').evaluate(el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/${width}-${tab}-操作区.png`,animations:'disabled'});await page.keyboard.press('Escape');}}
 await page.getByRole('button',{name:'修炼',exact:true}).click();await expect(page.getByRole('button',{name:'修炼至本分期瓶颈'})).toHaveCount(0);await expect(page.locator('.pv-support')).toHaveCount(0);await page.getByRole('button',{name:'修炼一阶',exact:true}).click();await expect.poll(async()=>(await saved(page)).pets!.owned[0].v3!.node).toBe(59);
 if(width===375) await page.keyboard.press('Escape');
 await navigateTo(page,'纳戒');await page.getByRole('navigation',{name:'纳戒分类'}).getByRole('button',{name:/^灵兽/}).click();await page.getByRole('button',{name:`查看${g.getItemConfig('pet_blood_wolf_wisp')!.name}`,exact:true}).click();await page.getByRole('button',{name:'合成一滴精血',exact:true}).click();await expect.poll(async()=>g.countUnlockedItem(await saved(page),'pet_blood_wolf_wisp')).toBe(10);await navigateTo(page,'灵兽');
 await page.getByRole('button',{name:'吸纳',exact:true}).click();const absorb=page.getByRole('dialog',{name:'吸纳灵血',exact:true});await expect(absorb.getByRole('button',{name:'吸纳一滴'})).toBeEnabled();await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/${width}-吸纳.png`,animations:'disabled'});await absorb.getByRole('button',{name:'吸纳一滴'}).click();await expect.poll(async()=>(await saved(page)).pets!.owned[0].v3!.blood).toBe(10);await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'潜能',exact:true}).click();const potential=page.getByRole('dialog',{name:'灵兽潜能',exact:true});await expect(potential).toContainText('王级');await expect(potential).toContainText('皇级');await expect(potential).not.toContainText('帝级');await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/${width}-潜能.png`,animations:'disabled'});await potential.getByRole('button',{name:'激活潜能',exact:true}).click();await expect.poll(async()=>(await saved(page)).pets!.owned[0].v3!.potentialRanks).toEqual({king:2,emperor:2,imperial:1});await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'进阶',exact:true}).click();
 await chooseGameOption(page.getByLabel('保资质丹',{exact:true}), 'king');for(const input of (await page.locator('.pv-evolve input[type=checkbox]').all()).slice(0,5))await input.check();await page.getByRole('button',{name:'查看进阶确认'}).click();await expect(page.getByRole('dialog').last()).toContainText('其余资质（含已锁定项）全部重置');await page.getByRole('button',{name:'确认执行',exact:true}).click();await expect.poll(async()=>(await saved(page)).pets!.owned[0].bloodStage).toBe(2);await expect(page.locator('.pv-hero-cultivation')).toContainText('10 / 20');
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'洗练',exact:true}).click();await expect(page.locator('.pv-growth .pv-stats tbody tr').last()).toBeVisible();await page.getByRole('button',{name:'洗练一次',exact:true}).click();
 await expect.poll(async()=>(await saved(page)).pets!.owned[0].v3!.refineCount).toBe(1);
 await page.getByRole('button',{name:'洗练十次',exact:true}).click();
 await expect.poll(async()=>(await saved(page)).pets!.owned[0].v3!.refineCount).toBeGreaterThan(1);
 if(width===375) await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'解灵',exact:true}).click();const confirm=page.getByRole('dialog').last();await expect(confirm.getByRole('button',{name:'确认执行'})).toBeDisabled();await expect(confirm).toContainText('5 秒');await expect(confirm.getByRole('button',{name:'确认执行'})).toBeEnabled({timeout:6000});expect((await saved(page)).pets!.owned).toHaveLength(1);await confirm.getByRole('button',{name:'取消',exact:true}).click();expect((await saved(page)).pets!.owned).toHaveLength(1);
 await page.getByRole('button',{name:'解灵',exact:true}).click();await expect(page.getByRole('button',{name:'确认执行'})).toBeEnabled({timeout:6000});await page.getByRole('button',{name:'确认执行'}).click();await expect.poll(async()=>(await saved(page)).pets!.owned.length).toBe(0);await page.reload();await navigateTo(page,'灵兽');await expect.poll(async()=>(await saved(page)).pets!.owned.length).toBe(0);await page.locator('.pet-roster-empty').first().click();await expect(page.getByRole('dialog',{name:'收服',exact:true})).toBeVisible();await page.keyboard.press('Escape');await navigateTo(page,'内视');await expect(page.getByRole('navigation',{name:'内视分页'})).toBeVisible();await expect(page.getByRole('navigation',{name:'修行快捷入口'})).toHaveCount(0);expect(errors).toEqual([]);
});
for(const width of [375,1280])test(`精血求购、转化、合成与吸纳一处完成 ${width}`,async({page},info)=>{
  let p=fixture();const pet=p.pets!.owned[0];pet.bloodStage=2;pet.v3!.node=60;pet.v3!.blood=10;p.pets!.codex.push('wolf:2');
  p=g.addItem(g.addItem(p,'pet_blood_ape_wisp',13).nextState,'pet_blood_snake_wisp',1).nextState;
  await boot(page,p,width);
  await page.getByRole('button',{name:'吸纳',exact:true}).click();
  const box=page.getByRole('dialog',{name:'吸纳灵血',exact:true}),pets=async()=>(await saved(page));
  const held=async(id:string)=>g.countUnlockedItem(await pets(),id);
  await expect(box.getByRole('button',{name:'不足 2 缕'})).toBeDisabled();
  await page.waitForTimeout(500);await page.screenshot({path:info.outputPath('blood.png')});
  expect(await box.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await box.getByRole('button',{name:'12 缕换 6 缕'}).click();
  await expect.poll(()=>held('pet_blood_wolf_wisp')).toBe(26);
  await box.locator('button').filter({hasText:/^购入$/}).click();
  await expect.poll(()=>held('pet_blood_wolf_wisp')).toBeGreaterThan(26);
  await box.getByRole('button',{name:'合成 2 滴'}).click();
  await expect.poll(()=>held('pet_blood_wolf_drop')).toBe(4);
  await box.getByRole('button',{name:'吸纳 4 滴'}).click();
  await expect.poll(async()=>(await pets()).pets!.owned[0].v3!.blood).toBe(14);
});
test('已有灵兽时仍能领取待领初宠',async({page})=>{const p=fixture();p.pets!.pendingStarter='ape';await boot(page,p,375);await page.getByRole('button',{name:'领取待领灵兽'}).click();await expect.poll(async()=>(await saved(page)).pets!.owned.length).toBe(2);expect((await saved(page)).pets!.pendingStarter).toBeNull();});

test('旧伙伴迁移仍保留原始档案且移除旧物入口',async({page})=>{const p=fixture();delete p.pets;delete p.petSystemVersion;p.companions={owned:[{id:'white_beast',level:1,experience:10,friendship:5}],activeIds:['white_beast']};await boot(page,p,375,true);await page.getByRole('button',{name:'确认迁入',exact:true}).click();await page.getByRole('button',{name:'确认永久迁入'}).click();await expect(page.locator('.pet-v3').first()).toBeVisible();expect((await saved(page)).pets!.rulesVersion).toBe(3);expect(JSON.stringify((await saved(page)).pets!.legacy)).toContain('white_beast');await expect(page.getByRole('button',{name:'旧物兑换',exact:true})).toHaveCount(0);});
// TODO(cloud-only): 原用例依赖已删除的本地跳时（saveLocal/simulateOffline），需服务端测试时钟后再恢复。
test.fixme('练气丹师可购买启灵丹方并实际炼制且不展示筑基丹方',async({page})=>{let p=g.createInitialPlayerState();p.realm={...p.realm,realmId:'qi',periodIndex:0,layer:10};p.lifespan.base=g.getRealmConfig('qi').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p.resources.spiritStone=g.unitsToMicros(10000);p.alchemy={...g.freshAlchemy(),rank:1,apprenticed:true};p.resources.herb=g.unitsToMicros(5000);for(const id of ['yaodan_1','yaorou_1'])p=g.addItem(p,id,100).nextState;await boot(page,p,375);await page.getByRole('button',{name:'返回大厅',exact:true}).click();await navigateTo(page,'宗门');await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();const shop=page.getByRole('region',{name:'长老丹药铺'});await expect(shop.locator('article')).toHaveCount(1);await expect(shop.locator('article')).toContainText('启灵通窍丹');await shop.locator('article').getByRole('button',{name:'购得丹方'}).click();await page.getByRole('button',{name:'确认购买',exact:true}).click();await expect.poll(async()=>(await saved(page)).alchemy!.learnedRecipes).toContain('qi_pet');await page.keyboard.press('Escape');await page.getByRole('button',{name:'开炉炼丹',exact:true}).click();await page.getByRole('navigation',{name:'丹药类别'}).getByRole('button',{name:'灵兽',exact:true}).click();await expect(page.locator('.alchemy-furnace')).toContainText('启灵通窍丹');await page.getByRole('button',{name:'引火开炉',exact:true}).click();await expect(page.getByRole('region',{name:'炼丹倒计时'})).toBeVisible();expect(g.countUnlockedItem(await saved(page),'alchemy_qi_pet')).toBe(0);await page.evaluate(async()=>{const path='/src/stores/gameStore.ts';const {useGameStore}=await import(path) as typeof import('../src/stores/gameStore');await (useGameStore.getState() as unknown as {simulateOffline:(ms:number)=>Promise<void>}).simulateOffline(7200);useGameStore.getState().dismissOffline();});expect(g.countUnlockedItem(await saved(page),'alchemy_qi_pet')).toBeGreaterThanOrEqual(8);await page.screenshot({path:'../../docs/pet-v3/compact-controls-evidence/375-启灵丹炼制.png',animations:'disabled'});});

test('未激活潜能提示；自动洗练出金停止并保存',async({page})=>{const p=fixture(),pet=p.pets!.owned[0];pet.bloodStage=4;p.pets!.codex.push('wolf:4');pet.v3!.refineCount=99;for(const stat of g.COMBAT_STAT_IDS)pet.v3!.multipliers[stat]=g.PET_V3.initialMultiplier;pet.v3!.locks=[];pet.king=false;pet.emperor=false;await boot(page,p,375);await page.getByRole('button',{name:'潜能',exact:true}).click();const modal=page.getByRole('dialog',{name:'灵兽潜能',exact:true});await expect(modal).toContainText('未激活潜能');await expect(modal.getByRole('button',{name:'激活潜能',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');await page.getByRole('button',{name:'洗练',exact:true}).click();await page.getByRole('button',{name:'自动洗练',exact:true}).click();await expect.poll(async()=>(await saved(page)).pets!.owned[0].v3!.refineCount).toBe(100);expect(g.petV3GoldCount((await saved(page)).pets!.owned[0].v3!)).toBeGreaterThan(0);expect(g.countUnlockedItem(await saved(page),'pet_marrow')).toBe(29);await page.reload();await navigateTo(page,'灵兽');expect((await saved(page)).pets!.owned[0].v3!.refineCount).toBe(100);});

for(const [width,height] of [[1280,800],[1440,900]])test(`中间与洗练一屏可见 ${width}x${height}`,async({page})=>{await boot(page,fixture(),width);await page.setViewportSize({width,height});await page.getByRole('button',{name:'洗练',exact:true}).click();await expect(page.locator('.pet-guide')).toHaveCount(0);await expect(page.getByRole('img',{name:'皇级潜能光圈',exact:true})).toBeVisible();await expect.poll(async()=>page.locator('.pet-potential-aura').evaluate((el)=>(el as HTMLImageElement).naturalWidth)).toBe(384);await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/${width}x${height}-一屏洗练.png`,animations:'disabled'});for(const selector of ['.pet-center','.pv-growth']){expect(await page.locator(selector).evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);}await expect(page.getByRole('button',{name:'自动洗练',exact:true})).toBeInViewport();await page.getByRole('button',{name:'查看全部属性与战斗说明'}).click();await expect(page.getByRole('dialog',{name:'灵兽属性与战斗说明'}).locator('tbody tr')).toHaveCount(11);await expect(page.getByRole('dialog',{name:'灵兽属性与战斗说明'}).getByRole('heading',{name:'灵兽属性与战斗说明'})).toBeInViewport({ratio:1});await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/${width}x${height}-属性说明.png`,animations:'disabled'});});
for(const [gold,tier] of [[0,null],[5,'king'],[11,'imperial']] as const)test(`潜能圈随资格显示 ${gold}金`,async({page})=>{const p=fixture(),pet=p.pets!.owned[0];for(const stat of g.COMBAT_STAT_IDS)pet.v3!.multipliers[stat]=g.PET_V3.initialMultiplier;for(const stat of g.COMBAT_STAT_IDS.slice(0,gold))pet.v3!.multipliers[stat]=13500;pet.v3!.locks=[...g.COMBAT_STAT_IDS.slice(0,gold)];pet.king=gold>=5;pet.emperor=gold>=8;await boot(page,p,1280);if(tier){await expect(page.locator('.pet-potential-aura')).toHaveAttribute('src',`/assets/pets/v3/aura-${tier}.png`);await expect.poll(async()=>page.locator('.pet-potential-aura').evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBe(384);await page.screenshot({path:`../../docs/pet-v3/compact-controls-evidence/1280-光圈-${tier}.png`,animations:'disabled'});}else await expect(page.locator('.pet-potential-aura')).toHaveCount(0);});
for(const blocked of ['resources','locked'])test(`一屏保留不可洗练原因 ${blocked}`,async({page})=>{const p=fixture();if(blocked==='resources')p.resources.spiritStone=g.unitsToMicros(0);else{const v=p.pets!.owned[0].v3!;for(const stat of g.COMBAT_STAT_IDS)v.multipliers[stat]=13500;v.locks=[...g.COMBAT_STAT_IDS];}await boot(page,p,1280);await page.setViewportSize({width:1280,height:800});await page.getByRole('button',{name:'洗练',exact:true}).click();await expect(page.getByRole('button',{name:'自动洗练',exact:true})).toBeDisabled();await expect(page.locator('.pv-refine-controls [role=status]')).toBeInViewport({ratio:1});expect(await page.locator('.pv-growth').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);});

for(const width of [375,1280])test(`灵兽修炼慢回执期间不移动面板 ${width}`,async({page})=>{
  const role=fixture();
  role.qiV2!.rootTested=true;
  role.mapProgress.lessons=[...g.GUIDE_MODULES];
  await boot(page,role,width);
  await page.getByRole('button',{name:'修炼',exact:true}).click();
  const button=page.locator('.pv-train-button');
  await expect(button).toHaveText('修炼一阶');
  await expect(button).toBeEnabled();
  await page.evaluate(()=>document.fonts.ready);
  const bounds=()=>Promise.all([page.locator('.pet-main'), page.locator('.pv-growth'), button].map(el=>el.boundingBox()));
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/sync/gongfa-v1',async route=>{
    if(route.request().postDataJSON().actions.some((a:{kind:string})=>a.kind==='pet'))await held;
    await route.continue();
  });
  const before=await bounds();
  try {
    await button.click();
    await expect(button).toBeDisabled();
    await expect(page.getByText('灵兽事务处理中…',{exact:false})).toBeVisible();
    await page.screenshot({path:test.info().outputPath('pet.png')});
    expect(await bounds()).toEqual(before);
  } finally { release(); }
  await expect.poll(async()=>(await saved(page)).pets!.owned[0].v3!.node).toBe(59);
  await expect(page.getByText('灵兽事务处理中…',{exact:false})).toHaveCount(0);
  await expect(button).toHaveText('突破境界');
  expect(await bounds()).toEqual(before);
});

test('未锁金色洗练先倒计时，取消不扣费',async({page})=>{
 const p=fixture();p.pets!.owned[0].v3!.locks.pop();
 await boot(page,p,375);
 await page.getByRole('button',{name:'洗练',exact:true}).click();
 for(const name of ['洗练一次','洗练十次','自动洗练']){
   await page.getByRole('button',{name,exact:true}).click();
   const dialog=page.getByRole('dialog',{name,exact:true});
   await expect(dialog).toContainText('未锁金资质可能丢失');
   await expect(dialog.getByRole('button',{name:'确认执行'})).toBeDisabled();
   await expect(dialog).toContainText('3 秒');
   await dialog.getByRole('button',{name:'取消'}).click();
 }
 expect((await saved(page)).pets!.owned[0].v3!.refineCount).toBe(0);
});

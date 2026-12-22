import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, settledPlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;
for (const width of [375, 1280]) {
  test('万宝主阁绿品灵兽购买 ' + width, async ({ page }, info) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    let p = g.createInitialPlayerState();
    p.realm.realmId = 'foundation';
    p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    if (p.qiV2) p.qiV2.rootTested = true;
    p = g.joinSect(p, 'qingyun').nextState;
    p.commerce.unlockedFloor = 1;
    p.commerce.bribedGate = true;
    p.resources.spiritStone = g.unitsToMicros(30000);
    await enterWithPlayer(page, p);
    await navigateTo(page, '坊市');
    await page.getByRole('button', { name: '万宝主阁', exact: true }).click();
    await page.screenshot({ path: info.outputPath('floor.png') });
    await page.getByRole('button', { name: /绿品灵兽/ }).click();
    const modal = page.getByRole('dialog', { name: /绿品灵兽/ });
    const buy = modal.getByRole('button', { name: /购买.*3,000/ });
    await expect(buy).toBeEnabled();
    await expect
      .poll(() =>
        modal
          .locator('img')
          .evaluateAll((images) => images.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length),
      )
      .toBe(6);
    await page.screenshot({ path: info.outputPath('choices.png') });
    const before = (await settledPlayer(page)).resources.spiritStone;
    for (let n = 1; n <= 5; n++) {
      if (n === 5) await modal.getByRole('button', {name:'云鹏', exact:true}).click();
      await buy.click();
      await expect(modal).toContainText('今日可购 ' + (5 - n) + '/5');
      await expect
        .poll(async () => (await settledPlayer(page)).resources.spiritStone)
        .toBe(before - g.unitsToMicros(n * 3000));
    }
    await expect(buy).toBeDisabled();
    const purchased = await settledPlayer(page);
    expect(purchased.pets!.owned).toHaveLength(0);
    expect(g.countUnlockedItem(purchased, 'pet_unbound_wolf')).toBe(4);
    expect(g.countUnlockedItem(purchased, 'pet_unbound_peng')).toBe(1);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'返回外苑'}).click();
    await navigateTo(page, '纳戒');
    await page.getByRole('navigation',{name:'纳戒分类'}).getByRole('button',{name:/灵兽/}).click();
    await page.getByRole('button',{name:'查看青狼（未认主）'}).click();
    const bond = page.getByRole('button',{name:'认主',exact:true});
    await expect(bond).toBeVisible();
    await page.screenshot({path:info.outputPath('bind.png')});
    await bond.click();
    await expect.poll(async () => (await settledPlayer(page)).pets!.owned.length).toBe(1);
    expect(g.countUnlockedItem(await settledPlayer(page), 'pet_unbound_wolf')).toBe(3);
    await page.getByRole('button',{name:'批量解灵',exact:true}).click();
    const batch = page.getByRole('dialog',{name:'批量解灵'});
    await batch.getByRole('button',{name:'全选 4 只'}).click();
    await batch.getByRole('button',{name:'减少青狼'}).click();
    await expect(batch).toContainText('已选 3 只 · 可得 9～15 缕');
    await batch.getByRole('button',{name:'增加青狼'}).click();
    await expect(batch).toContainText('已选 4 只 · 可得 12～20 缕');
    expect(await batch.evaluate(el=>el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const confirm = batch.getByRole('button',{name:/确认解灵/});
    await expect(confirm).toBeDisabled();
    await expect(confirm).toBeEnabled({timeout:8000});
    await page.screenshot({path:info.outputPath('dissolve.png')});
    await confirm.click();
    await expect(batch).toBeHidden();
    const after = await settledPlayer(page);
    expect(after.inventory.some(i=>g.unboundPetSpecies(i.itemId))).toBe(false);
    const drops = g.countUnlockedItem(after, 'pet_blood_wolf_wisp');
    expect(drops).toBeGreaterThanOrEqual(9);
    expect(drops).toBeLessThanOrEqual(15);
    expect(g.countUnlockedItem(after,'pet_blood_peng_wisp')).toBeGreaterThanOrEqual(3);
    await navigateTo(page,'灵兽');
    await page.getByRole('button',{name:'解灵',exact:true}).click();
    const yardConfirm = page.getByRole('dialog',{name:'解灵确认'});
    await expect(yardConfirm).toContainText('3～5 缕');
    await yardConfirm.getByRole('button',{name:/确认执行/}).click({timeout:9000});
    await expect.poll(async () => (await settledPlayer(page)).pets!.owned.length).toBe(0);
    await page.reload();
    await expect(page.getByLabel('云山大厅')).toBeVisible();
    const gain = g.countUnlockedItem(await settledPlayer(page),'pet_blood_wolf_wisp') - drops;
    expect([3,4,5]).toContain(gain);
  });
}

for (const width of [375, 1280]) {
  test('六种未认主灵兽、锁定保护与取消解灵 ' + width, async ({page}, info) => {
    await page.setViewportSize({width, height:width === 375 ? 667 : 800});
    let p = g.createInitialPlayerState();
    p.realm.realmId = 'foundation';
    p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    if (p.qiV2) p.qiV2.rootTested = true;
    p = g.joinSect(p, 'qingyun').nextState;
    for (const species of g.PET_SPECIES) p = g.addItem(p,g.unboundPetItem(species),2).nextState;
    p.inventory.find(e => e.itemId === 'pet_unbound_snake')!.locked = true;
    await enterWithPlayer(page,p);
    await navigateTo(page,'纳戒');
    await page.getByRole('navigation',{name:'纳戒分类'}).getByRole('button',{name:/灵兽/}).click();
    await page.getByRole('button',{name:'查看青狼（未认主）'}).click();
    await page.getByRole('button',{name:'解灵',exact:true}).click();
    const dialog = page.getByRole('dialog',{name:'批量解灵'});
    await expect(dialog).toContainText('已选 1 只');
    await expect(dialog.getByRole('button',{name:'增加灵蛇'})).toBeDisabled();
    await dialog.getByRole('button',{name:'全选 10 只'}).click();
    await expect(dialog).toContainText('已选 10 只 · 可得 30～50 缕');
    await expect(dialog.getByRole('button',{name:'增加云鹏'})).toBeInViewport({ratio:1});
    await expect(dialog.getByRole('button',{name:/确认解灵/})).toBeInViewport();
    await expect(dialog.getByRole('button',{name:'取消',exact:true})).toBeInViewport();
    expect(await dialog.evaluate(el=>el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({path:info.outputPath('six.png')});
    await dialog.getByRole('button',{name:'取消',exact:true}).click();
    await expect(dialog).toBeHidden();
    const saved = await settledPlayer(page);
    expect(saved.inventory.filter(i=>g.unboundPetSpecies(i.itemId)).map(e=>e.quantity)).toEqual([2,2,2,2,2,2]);
  });
}

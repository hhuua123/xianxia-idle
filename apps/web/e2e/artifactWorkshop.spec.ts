import { test, expect, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer, storePlayer } from './accountHelpers';
import { navigateTo } from './lobbyHelpers';
const g = ('default' in shared ? shared.default : shared) as typeof shared;
async function train(page: Page, n: number) {
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await press('培养');
  for (let i = 0; i < n; i++) {
    await page.locator('.fb-stack .fb-primary').click();
    await press('确认强化');
    await expect(page.getByRole('dialog', { name: '强化' })).toHaveCount(0);
  }
}
async function wake(page: Page, name: string, slot = '神通') {
  const press = (label: string) => page.getByRole('button', { name: label, exact: true }).click();
  await press('神通与被动');
  await press(name);
  await press('觉醒' + slot);
  await press('确认觉醒' + slot);
  await expect(page.getByRole('dialog', { name: '觉醒' + slot })).toHaveCount(0);
}
for (const width of [375, 1280])
  test(`法宝炼制、切换与洗炼持久化 ${width}`, async ({ page }) => {
    test.setTimeout(50000);
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    let p = g.createInitialPlayerState();
    p.realm = { ...p.realm, realmId: 'jindan' };
    p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
    p.resources.spiritStone = g.unitsToMicros(24000);
    p.resources.iron = g.unitsToMicros(0);
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    for (const id of g.ART.raw) p = g.addItem(p, id, 10).nextState;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const picture = async (name: string) => {
      await page.evaluate(() =>
        Promise.all(
          Array.from(document.querySelectorAll<HTMLImageElement>('.fb-workshop img')).map((i) => i.decode()),
        ),
      );
      await page.screenshot({ path: `/tmp/fb-${width}-${name}.png`, animations: 'disabled' });
      expect(
        await page.locator('.fb-workshop').evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    };
    await enterWithPlayer(page, p);
    await navigateTo(page, '内视');
    await button('本命法宝').click();
    await expect(page.locator('.fb-forms button')).toHaveCount(16);
    await button('葫芦').click();
    await picture('create');
    await button('下一步 · 题名').click();
    await button('紫霄').click();
    await button('中缀 · 聚灵').click();
    await button('镇岳').click();
    await picture('name');
    await expect(page.locator('.fd-path button')).toHaveCount(3);
    await button('下一步 · 炼制').click();
    await picture('review');
    await expect(page.locator('.fd-review')).toContainText('紫霄镇岳葫芦');
    await page.locator('.fb-primary').click();
    await expect(page.locator('.fb-deltas span')).toHaveCount(6);
    await button('确认炼制').click();
    await expect(button('佩戴法宝')).toBeVisible();
    await picture('detail');
    expect((await storePlayer(page)).artifacts.list[0]).toMatchObject({
      form: 12,
      prefix: 15,
      middle: 6,
      skill: -1,
      passive: -1,
      runes: [],
    });
    await page.locator('.fb-stack .fb-primary').click();
    await expect(page.getByText('佩戴此件时的属性变化')).toBeVisible();
    await expect(page.locator('.fb-deltas span')).toHaveCount(6);
    await page.keyboard.press('Escape');
    expect((await storePlayer(page)).artifacts.equipped).toBeNull();
    await expect(button('器纹')).toHaveCount(0);
    await train(page, 3);
    await expect(button('神通与被动')).toHaveCount(0);
    await expect(button('器纹')).toBeVisible();
    await train(page, 2);
    await button('神通与被动').click();
    await expect(page.locator('.fb-awaken-options button')).toHaveCount(6);
    await picture('passive');
    await wake(page, '厚土载物', '被动');
    await train(page, 3);
    await button('神通与被动').click();
    await expect(page.locator('.fb-awaken-options button')).toHaveCount(4);
    await picture('first');
    await wake(page, '万剑归宗');
    await expect(page.locator('.fb-settings')).toContainText('先发制人');
    await page.locator('.fb-learn button').first().click();
    await expect(page.locator('.fu-resource[data-short=true]').filter({ hasText: '玄铁' })).toBeVisible();
    await expect(button('确认修炼神通')).toBeDisabled();
    await button('取消').click();
    await button('培养').click();
    await button('佩戴法宝').click();
    await button('确认佩戴').click();
    await expect.poll(async () => (await storePlayer(page)).artifacts.equipped).toBe(1);
    await page.locator('.fb-stack .fb-primary').click();
    await button('确认强化').click();
    await expect.poll(async () => (await storePlayer(page)).artifacts.list[0].plus).toBe(9);
    await button('器纹').click();
    await button('洗炼 · 免费').click();
    await button('确认洗炼').click();
    await expect(button('保留原纹')).toBeVisible();
    await picture('runes');
    await page.reload();
    await navigateTo(page, '内视');
    await button('本命法宝').click();
    await button('器纹 · 待选').click();
    await button('保留原纹').click();
    await button('确认保留原纹').click();
    await expect.poll(async () => (await storePlayer(page)).artifacts.list[0].candidate).toBeNull();
    await button('神通与被动').click();
    await picture('skill');
    await expect(button('重塑法宝')).toBeInViewport();
    await button('丹火与灵料').click();
    await expect(page.getByText('蓝阶丹火')).toBeVisible();
    await button('神通录').click();
    await picture('lib');
    expect(errors).toEqual([]);
  });

for (const width of [375, 1280])
  test(`元婴灵髓、紫阶升华与藏经兑换 ${width}`, async ({ page }) => {
    test.setTimeout(45000);
    await page.setViewportSize({ width, height: 812 });
    let p = g.createInitialPlayerState();
    p.realm = { ...p.realm, realmId: 'yuanying' };
    p.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
    p = g.joinSect(p, 'qingyun').nextState;
    p.sect.rank = 2;
    p.sect.contribution = 1500;
    p.resources.spiritStone = g.unitsToMicros(90000);
    p.forging = { ...g.freshForging(), rank: 2, apprenticed: true, manualRanks: [1, 2] };
    p.mapProgress.lessons = [...g.GUIDE_MODULES];
    for (const id of [...g.ART.raw, ...g.ART.fuel]) p = g.addItem(p, id, 24).nextState;
    const use = (c: gIntent) => {
      const r = g.executeArtifact(p, p.artifacts.serial + 1, c, { keyLow: 3, keyHigh: 5 }, 1);
      if (!r.ok) throw Error(r.reason);
      p = r.nextState;
    };
    use({ type: 'craft', form: 3, prefix: 1, middle: 2 });
    for (let i = 0; i < 10; i++)
      use({ type: 'strength', id: 1, raw: g.selectArtifactMaterials(p, i < 5 ? 1 : 2) });
    const click = async (name: string) => page.getByRole('button', { name, exact: true }).click();
    await enterWithPlayer(page, p);
    await navigateTo(page, '内视');
    await click('本命法宝');
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await click('丹火与灵料');
    await click('升为紫火 · 5,000 灵石');
    await click('确认升火');
    await expect.poll(async () => (await storePlayer(page)).artifacts.fire).toBe(1);
    await page.locator('.fb-body aside button').first().click();
    await click('升华 · 12,000 灵石');
    await click('确认升华');
    await expect.poll(async () => (await storePlayer(page)).artifacts.list[0].grade).toBe(1);
    await click('器纹');
    await page.screenshot({ path: `/tmp/fb-${width}-purple.png` });
    await navigateTo(page, '宗门');
    await click('炼器房');
    await click('进入炼器房');
    if (width === 375) await click('六器谱');
    await click('法宝灵料');
    await click('开炉 · 200 灵石');
    await click('确认炼制灵髓');
    await expect.poll(async () => (await storePlayer(page)).artifacts.spirits[1], { timeout: 14000 }).toBe(1);
    await page.keyboard.press('Escape');
    await click('返回宗门');
    await click('藏书阁');
    await click('与其交流');
    await click('学习功法');
    await click('法宝神通');
    await page.getByRole('button', { name: '宗门贡献 1,000', exact: true }).first().click();
    await click('确认领悟');
    await expect.poll(async () => (await storePlayer(page)).artifacts.learned).toContain(4);
  });
type gIntent = import('@xianxia/shared').ArtifactIntent;
test('材料不足可直达对应秘境', async ({ page }) => {
  const p = g.createInitialPlayerState();
  p.realm.realmId = 'jindan';
  p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  await enterWithPlayer(page, p);
  await navigateTo(page, '内视');
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('本命法宝');
  await click('炼制');
  await click('冰凤岛 ›');
  await expect(page.locator('.secret-screen')).toContainText('冰凤岛');
});

test('独立试炼可跨日洗炼、携灵兽试法，刷新重置且不访问游戏服务', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/')) errors.push(req.url());
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?artifactPreview=1');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('鼎');
  await click('炼制');
  await page.locator('.fb-primary').click();
  await click('确认炼制');
  await train(page, 8);
  await wake(page, '万剑归宗');
  await click('佩戴法宝');
  await click('确认佩戴');
  await click('器纹');
  await click('洗炼 · 免费');
  await click('确认洗炼');
  await click('保留原纹');
  await click('确认保留原纹');
  await expect(page.getByText('今日免费 11 / 12')).toBeVisible();
  await click('快进一天');
  await expect(page.getByText('今日免费 12 / 12')).toBeVisible();
  await expect(page.getByRole('button', { name: '卸下法宝' })).toBeVisible();
  await click('演武试法');
  const report = page.getByRole('dialog', { name: '试法演武' });
  await expect(report).toContainText('啸月玄狼');
  await click('跳过直达结算');
  await page.getByRole('button', { name: /战报全文/ }).click();
  await expect(page.getByRole('dialog', { name: '逐回合战报' })).toContainText('万剑归宗');
  await page.reload();
  await expect(page.locator('.fb-forms button')).toHaveCount(16);
  expect(errors).toEqual([]);
});

for (const width of [375, 1280])
  test('题名锁定、生活神通、重塑与定向洗炼 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 720 });
    await page.goto('/?artifactPreview=1');
    const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const shot = async (stage: string) => {
      await page
        .locator('.fb-workshop img')
        .evaluateAll((imgs) => Promise.all(imgs.map((img) => (img as HTMLImageElement).decode())));
      await page.screenshot({ path: `/tmp/fd-${width}-${stage}.png`, animations: 'disabled' });
    };
    await press('鼎');
    await press('题名');
    await press('下一页');
    await press('长生');
    await press('锁定前缀');
    await press('随机取名');
    await expect(page.getByRole('button', { name: '前缀 · 长生' })).toBeVisible();
    await press('省去中缀');
    if (!(await page.getByRole('button', { name: '镇岳', exact: true }).count())) await press('上一页');
    await press('镇岳');
    await press('省去中缀');
    await press('下一步 · 炼制');
    await press('上一步');
    await press('补上中缀');
    await expect(page.getByRole('button', { name: '中缀 · 镇岳' })).toBeVisible();
    await press('省去中缀');
    await press('神通录');
    await expect(page.getByRole('dialog', { name: '神通录' })).toBeVisible();
    await page.keyboard.press('Escape');
    await press('下一步 · 炼制');
    await expect(page.locator('.fd-showcase h2')).toHaveText('长生鼎');
    await shot('all');
    await press('炼制 · 3,000 灵石');
    await press('确认炼制');
    await expect(page.locator('.fb-art h2')).toHaveText('长生鼎');
    await train(page, 10);
    await wake(page, '灵气汇聚', '被动');
    await wake(page, '聚气成灵');
    await expect(page.locator('.fb-settings')).toContainText('聚气成灵');
    await press('神通录');
    await page.locator('.fb-library > div').filter({ hasText: '万剑归宗' }).getByRole('button').click();
    await press('确认领悟');
    await page.locator('.fb-body aside button').first().click();
    await press('重塑法宝');
    await press('进入重塑');
    await expect(page.locator('.fd-path')).not.toContainText('触发');
    await press('神通');
    await press('斗法');
    await press('万剑归宗');
    await press('下一步 · 触发');
    await press('先发制人');
    await press('重塑');
    await shot('reshape');
    await page.locator('.fd-controls .fb-primary').click();
    const warning = page.getByRole('dialog', { name: '重塑' });
    await expect(warning.locator('.fb-confirm')).toBeDisabled();
    await expect(warning).toContainText('覆盖原配置');
    await expect(warning.locator('.fb-changes')).toContainText('聚气成灵');
    await expect(warning.locator('.fb-changes')).toContainText('万剑归宗');
    await expect(warning).toContainText('10,000 灵石');
    await shot('risk');
    await press('确认重塑');
    await press('神通与被动');
    await expect(page.locator('.fb-settings')).toContainText('先发制人');
    await press('器纹');
    await press('任意器纹 · 选择目标');
    await expect(page.locator('.fd-runes button')).toHaveCount(19);
    await press('青龙力');
    await press('增加洗炼上限');
    await press('洗炼 · 免费');
    await expect(page.getByRole('dialog', { name: '洗炼' })).toContainText('最多 2 次');
  });

test('五级重塑可切换分支，返回时保留草稿并按原价复核', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?artifactPreview=1');
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await press('炼制');
  await press('炼制 · 3,000 灵石');
  await press('确认炼制');
  test.setTimeout(60000);
  await train(page, 10);
  await wake(page, '万剑归宗');
  await press('神通录');
  await page.locator('.fb-library > div').filter({ hasText: '九霄神雷' }).getByRole('button').click();
  await press('确认领悟');
  await press('丹火与灵料');
  await press('升为紫火 · 5,000 灵石');
  await press('确认升火');
  for (let i = 0; i < 9; i++) await press('增加炉数');
  await press('开炉 · 2,000 灵石');
  await press('确认炼制灵髓');
  await press('快进一刻');
  await page.locator('.fb-body aside button').first().click();
  await press('升华 · 12,000 灵石');
  await press('确认升华');
  await train(page, 10);
  await press('神通与被动');
  for (let n = 2; n <= 5; n++) {
    await page
      .locator('.fb-learn')
      .first()
      .getByRole('button', { name: '升至 ' + n + ' 级' })
      .click();
    await press('确认修炼神通');
  }
  await press('重塑法宝');
  await press('进入重塑');
  await press('分支');
  await page.getByRole('button', { name: /多段归一/ }).click();
  await press('神通');
  await press('九霄神雷');
  await press('万剑归宗');
  await press('重塑');
  await expect(page.locator('.fd-review')).toContainText('多段归一');
  await press('重塑 · 0 灵石');
  await press('确认重塑');
  await expect(page.locator('.fb-settings')).toContainText('多段归一');
});

for (const width of [375, 1280])
  test('法宝分页展示稳定与升级明细 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?artifactPreview=1');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    for (const name of ['鼎', '炼制', '炼制 · 3,000 灵石', '确认炼制', '培养']) await button(name).click();
    await train(page, 8);
    await wake(page, '万剑归宗');
    await button('培养').click();
    const portrait = page.locator('.fb-art .fd-vessel img');
    await expect(portrait).toBeInViewport();
    const measure = () => Promise.all([portrait.boundingBox(), button('培养').boundingBox()]);
    const baseline = await measure();
    await page.locator('.fb-stack .fb-primary').click();
    await expect(page.locator('.fu-level')).toContainText('蓝阶 +9');
    await expect(page.locator('.fu-resource').first()).toContainText('1,000');
    const materials = await page.locator('.fu-resource b').allTextContents();
    expect(materials.slice(1).reduce((total, n) => total + Number(n), 0)).toBe(2);
    await expect(button('确认强化')).toBeInViewport();
    await button('取消').click();
    await button('神通与被动').click();
    await expect.poll(measure).toEqual(baseline);
    await expect(button('重塑法宝')).toBeInViewport();
    await page.locator('.fb-learn button').first().click();
    await expect(page.locator('.fu-effects strong').first()).toHaveText('58%');
    await expect(page.locator('.fu-resource')).toHaveCount(3);
    await expect(button('确认修炼神通')).toBeInViewport();
    await button('取消').click();
    await button('器纹').click();
    await expect.poll(measure).toEqual(baseline);
    await expect(button('重塑法宝')).toBeInViewport();
    await button('任意器纹 · 选择目标').click();
    await expect.poll(measure).toEqual(baseline);
    await expect(button('重塑法宝')).toBeInViewport();
  });

test('第二件法宝独立觉醒，沿用首悟且修炼等级独立', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?artifactPreview=1');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  for (const form of ['鼎', '镜']) {
    if (form === '镜') await click('炼制法宝');
    await click(form);
    await click('炼制');
    await click('炼制 · 3,000 灵石');
    await click('确认炼制');
    await expect(page.locator('.fb-settings nav button')).toHaveCount(1);
    await train(page, 8);
    await click('神通与被动');
    await expect(page.locator('.fb-awaken').first().locator('.fb-awaken-options button')).toHaveCount(
      form === '鼎' ? 4 : 1,
    );
    await wake(page, '万剑归宗');
    await expect(page.locator('.fb-learn')).toContainText('万剑归宗 · 1 级');
    if (form === '鼎') {
      await click('升至 2 级');
      await click('确认修炼神通');
      await expect(page.locator('.fb-learn')).toContainText('万剑归宗 · 2 级');
    }
  }
  await page.locator('.fb-body aside button').first().click();
  await click('神通与被动');
  await expect(page.locator('.fb-learn')).toContainText('万剑归宗 · 2 级');
});

for (const width of [320, 375, 1024, 1280])
  test('图上小按钮可点，锁定保护与分解倒计时 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await page.goto('/?artifactPreview=1');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    for (const name of ['葫芦', '炼制', '炼制 · 3,000 灵石', '确认炼制']) await button(name).click();
    const tools = page.getByRole('group', { name: '法宝操作' });
    await expect(tools.getByRole('button')).toHaveCount(3);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.screenshot({ animations: 'disabled', path: `/tmp/fba-${width}-tools.png` });
    expect(
      await tools.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const card = el.parentElement!;
        const bounds = card.getBoundingClientRect();
        return (
          box.top >= bounds.top &&
          box.bottom <= bounds.bottom &&
          box.x >= bounds.x &&
          box.right <= bounds.right &&
          Array.from(card.querySelectorAll('.fd-vessel img,h2,small,.fb-primary')).every((e) => {
            const r = e.getBoundingClientRect();
            return box.right <= r.x || box.x >= r.right || box.bottom <= r.y || box.y >= r.bottom;
          })
        );
      }),
    ).toBe(true);
    await button('锁定').click();
    await button('确认锁定').click();
    await expect(button('分解')).toBeDisabled();
    await expect(button('重塑法宝')).toBeDisabled();
    await button('解锁').click();
    await button('确认解锁').click();
    await button('重塑法宝').click();
    await expect(button('进入重塑')).toBeVisible();
    await expect(page.getByRole('dialog', {name:'重塑法宝'})).toContainText('进入编辑不扣费');
    await button('取消').click();
    await expect(tools).toBeVisible();
    await button('分解').click();
    const modal = page.getByRole('dialog', { name: '分解' });
    const confirm = modal.locator('.fb-confirm');
    await expect(confirm).toBeDisabled();
    await expect(confirm).toContainText('5 秒');
    await expect(modal).toContainText('无法找回');
    await expect(modal.locator('.fb-loss tbody tr')).toHaveCount(4);
    await expect(modal.locator('.fb-loss tbody tr').first()).toContainText('+2−1');
    await expect(confirm).toBeInViewport();
    await page.screenshot({ path: `/tmp/fba-${width}-salvage.png` });
    await expect(confirm).toContainText('4 秒');
    await button('取消').click();
    await button('分解').click();
    await expect(confirm).toContainText('5 秒');
    await expect(confirm).toBeDisabled();
    await expect(confirm).toBeEnabled({ timeout: 7500 });
    await expect(tools).toHaveCount(1);
    await button('确认分解').click();
    await expect(page.locator('.fb-forms button')).toHaveCount(16);
  });

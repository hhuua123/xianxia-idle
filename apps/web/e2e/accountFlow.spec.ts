import { test, expect, type Page } from '@playwright/test';
import { finishPrologue, loginAs, seedAccount } from './accountHelpers';

const unique = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

async function openSettings(page: Page) {
  await page.getByRole('button', { name: '设置', exact: true }).click();
  return page.getByRole('dialog', { name: '系统设置' });
}

for (const width of [375, 1280])
  test(`新号：确认建号 → 楔子 → 创角 → 序章 → 测灵根，刷新保持登录 ${width}`, async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: width === 375 ? 667 : 720 });
    await page.goto('/');
    const form = page.getByRole('form', { name: '登入云籍' });
    const username = unique('newbie');
    await form.getByLabel('账号', { exact: true }).fill(username);
    await form.getByLabel('密码', { exact: true }).fill('e2e-password-01');
    await form.getByRole('button', { name: '登入云籍', exact: true }).click();

    const confirm = page.getByRole('dialog', { name: '开辟新洞府' });
    await expect(confirm).toContainText(username);
    await confirm.getByRole('button', { name: '返回修改', exact: true }).click();
    await expect(confirm).toBeHidden();
    await form.getByRole('button', { name: '登入云籍', exact: true }).click();
    await confirm.getByRole('button', { name: '确认创建', exact: true }).click();

    const opening = page.getByRole('dialog', { name: '楔子 · 雾里闻铃' });
    await expect(opening).toBeVisible();
    await expect(page.locator('.role-form')).toHaveCount(0);
    if (width === 375) {
      await opening.getByRole('button', { name: '跳过', exact: true }).click();
      await opening.getByRole('alertdialog').getByRole('button', { name: '跳过' }).click();
    } else {
      for (const phrase of ['无舌的铜铃', '第八天清晨', '当心脚下', '药篓', '你叫什么名字？']) {
        await expect(opening.locator('.story-line')).toContainText(phrase);
        await expect(opening.locator('.story-next')).toBeVisible();
        await opening.getByRole('button', { name: '继续', exact: true }).click();
      }
    }
    await expect(page.getByRole('heading', { name: '定道号 · 入仙途' })).toBeVisible();
    const submit = page.getByRole('button', { name: '踏入仙途', exact: true });
    await expect(submit).toBeDisabled();
    const nameInput = page.getByRole('textbox', { name: /^道号/ });
    await expect(page.getByText('请先选择性别')).toBeVisible();
    await nameInput.fill('管理员');
    await nameInput.blur();
    await expect(page.getByRole('alert').filter({ hasText: '道号含有不当用语，请换一个' })).toBeVisible();
    await expect(submit).toBeDisabled();
    await nameInput.fill('青云子');
    await expect(submit).toBeDisabled();
    await page.getByRole('radio', { name: '女修' }).click();
    await expect(submit).toBeDisabled();
    await page.getByRole('radio', { name: '头像 3' }).click();
    await expect(page.getByRole('region', { name: '角色预览' })).toContainText('青云子');
    await expect(submit).toBeEnabled();
    await expect(submit).toBeInViewport();
    const avatar = await page.getByRole('radio', {name:'头像 3'}).locator('img').getAttribute('src');
    await submit.click();
    await expect(page.locator('.story-speaker-avatar')).toHaveAttribute('src', avatar!);
    await finishPrologue(page);
    const testRoots = page.getByRole('button', { name: '免费测灵根', exact: true });
    await expect(testRoots).toBeEnabled();
    await expect(testRoots).toBeInViewport();
    await testRoots.click();
    await expect(testRoots).toHaveCount(0);
    await page.getByRole('button', {name: '返回大厅'}).click();
    for (const lesson of ['灵根','功法','内视','纳戒','洞府','坊市','地图']) {
      await expect(page.locator('.guide-sheet h2')).toHaveText(lesson);
      await page.locator('.guide-next').click();
    }
    await page.getByRole('button', {name:'内视',exact:true}).click();
    await expect(page.locator('[data-ns-anchor="character"]')).toHaveAttribute('src', '/assets/lobby_v2/actors/actor_female.webp');
    await page.getByRole('button',{name:'返回大厅',exact:true}).click();
    const actor = page.locator('.lv2-actor-img');
    await expect(actor).toHaveAttribute('src', '/assets/lobby_v2/actors/actor_female.webp');
    await expect(actor).toBeInViewport();
    await expect.poll(() => actor.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByRole('heading', { name: '青云子', exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('xianxia-local-save')))).toEqual([]);
    await page.reload();
    await expect(page.getByRole('heading', { name: '青云子', exact: true }).first()).toBeVisible();
    await expect(actor).toHaveAttribute('src', '/assets/lobby_v2/actors/actor_female.webp');
    await expect(form).toBeHidden();
  });

test('男修登录大厅仍显示原有打坐立绘', async ({ page }) => {
  const account = await seedAccount(page);
  await page.goto('/');
  await loginAs(page, account.username, account.password);
  const actor = page.locator('.lv2-actor-img');
  await expect(actor).toHaveAttribute('src', '/assets/lobby_v2/actors/actor_base.webp');
  await expect(actor).toBeInViewport();
});

test('账号记忆：退出后列表显示道号#编号与账号名，记住密码可一键切换', async ({ page }) => {
  test.setTimeout(60000);
  const a = await seedAccount(page), b = await seedAccount(page);
  await page.goto('/');
  await loginAs(page, a.username, a.password);
  let settings = await openSettings(page);
  await settings.getByRole('button', { name: '切换账号', exact: true }).click();
  await settings.getByRole('button', { name: '登录其他账号', exact: true }).click();

  const form = page.getByRole('form', { name: '登入云籍' });
  await expect(form.getByLabel('账号', { exact: true })).toHaveValue('');
  await loginAs(page, b.username, b.password);

  settings = await openSettings(page);
  await settings.getByRole('button', { name: '切换账号', exact: true }).click();
  const list = settings.getByRole('list', { name: '本机记住的账号' });
  const rowA = list.getByRole('button', { name: new RegExp(`切换到 测试道友#\\d+，账号 ${a.username}，已存密码`) });
  await expect(rowA).toBeVisible();
  await expect(list.getByRole('button', { name: new RegExp(`当前账号 .*账号 ${b.username}`) })).toBeVisible();
  await list.getByRole('button', { name: '移除账号 ' + a.username }).click();
  const review = list.getByRole('group', {name:'移除账号 ' + a.username});
  await expect(review).toContainText('云端角色和存档保留');
  await expect(review.getByRole('button', {name:'移除', exact:true})).toBeDisabled();
  await review.getByRole('button', {name:'取消'}).click();
  await rowA.click();
  await expect(page.getByText(/已切换到 测试道友#\d+/)).toBeVisible();

  settings = await openSettings(page);
  await expect(settings).toContainText(a.username);
});

test('已有账号密码错误：提示错误，不弹建号确认', async ({ page }) => {
  const account = await seedAccount(page);
  await page.goto('/');
  const form = page.getByRole('form', { name: '登入云籍' });
  await form.getByLabel('账号', { exact: true }).fill(account.username);
  await form.getByLabel('密码', { exact: true }).fill('wrong-password-00');
  await form.getByRole('button', { name: '登入云籍', exact: true }).click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('dialog', { name: '开辟新洞府' })).toHaveCount(0);
});

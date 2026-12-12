import { expect, type Page } from '@playwright/test';
export async function navigateTo(page: Page, name: string) {
  const detail = page.getByRole('dialog', {name:'典籍详情',exact:true});
  // 刷新后先读云端会话，界面稍后才出现；等任一入口可见再判断该点哪里。
  const nav = page.getByRole('navigation', { name: /^(主导航|随身玉简)$/ });
  await expect(nav.or(page.getByRole('button', { name: /^返回(大厅|宗门|内视)$/ })).or(detail).first()).toBeVisible({ timeout: 15000 });
  if(await detail.isVisible()) await page.keyboard.press('Escape');
  const itinerary = page.getByRole('dialog', { name: / · 行程笺$/ });
  if (await itinerary.isVisible()) await itinerary.getByRole('button', { name: '关闭', exact: true }).click();
  const sectBack = page.getByRole('button',{name:'返回宗门',exact:true});
  if(await sectBack.isVisible()) await sectBack.click();
  // 图鉴页的返回键先回内视，再从内视回大厅。
  const neishiBack = page.getByRole('button', { name: '返回内视', exact: true });
  const fromBestiary = await neishiBack.isVisible();
  if (fromBestiary) await neishiBack.click();
  const back = page.getByRole('button', { name: '返回大厅', exact: true });
  if (fromBestiary) await expect(back).toBeVisible();
  if (await back.isVisible()) await back.click();
  const target = name === '宗门' ? '师门' : name === '大地图' ? '地图' : name;
  if (target === '修炼') return;
  // 图鉴不再是大厅入口，收在内视页「内视分页」里。
  if (target === '图鉴') {
    await page.getByRole('navigation', { name: '随身玉简' }).getByRole('button', { name: /^内视( |$)/ }).click();
    await page.getByRole('navigation', { name: '内视分页' }).getByRole('button', { name: '图鉴', exact: true }).click();
    return;
  }
  // Lobby v2 splits entries into 主导航 and 随身玉简; desktop labels add a subtitle ("洞府 经营修行").
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page
    .getByRole('navigation', { name: /^(主导航|随身玉简)$/ })
    .getByRole('button', { name: new RegExp(`^${escaped}( |$)`) })
    .click();
}
export async function toggleTheme(page: Page) {
  const dialog = page.getByRole('dialog', { name: '系统设置' });
  if (!(await dialog.isVisible()))
    await page.getByRole('button', { name: '设置', exact: true }).click();
  await dialog.getByRole('button', { name: '切换昼夜主题' }).click();
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
}
export async function saveOnline(page: Page) {
  const dialog = page.getByRole('dialog', { name: '系统设置' });
  if (!(await dialog.isVisible()))
    await page.getByRole('button', { name: '设置', exact: true }).click();
  const save = dialog.getByRole('button', { name: '立即同步', exact: true });
  await save.click();
  await expect(save).toBeEnabled();
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
}

export async function inspectAtlasNode(page: Page, name: string, locked = false) {
  await page
    .getByRole('button', {
      name: `查看${name}${locked ? ' · 未解锁' : ''}`,
      exact: true,
    })
    .press('Enter');
}

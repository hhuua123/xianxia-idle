import { expect, test } from '@playwright/test';
import * as shared from '@xianxia/shared';

const g = ('default' in shared ? shared.default : shared) as typeof shared;

test('整表图标可解码，缩到纳戒尺寸仍有图案且不重复', async ({ page }) => {
  await page.goto('/');
  const errors = await page.evaluate(async (rows) => {
    const seen = new Map<string, string>();
    const errors: string[] = [];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 40;
    const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    for(const {id,icon} of rows){
      const img = new Image();
      img.src = icon;
      try {
        await img.decode();
        ctx.clearRect(0,0,40,40);
        ctx.drawImage(img,0,0,40,40);
        const data=ctx.getImageData(0,0,40,40).data;
        if(!data.some((value,i)=>i%4===3 && value>127))errors.push('空图 '+id);
        const key=canvas.toDataURL();
        if(seen.has(key))errors.push(id+' 与 '+seen.get(key)+' 相同');
        seen.set(key,id);
      } catch {errors.push('读取失败 '+id);}
    }
    return errors;
  },g.ITEM_REGISTRY.map(({id,icon})=>({id,icon})));
  expect(errors).toEqual([]);
});

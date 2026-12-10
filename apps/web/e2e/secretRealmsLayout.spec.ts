import {test,expect} from '@playwright/test';
for(const [width,height] of [[375,667],[375,812],[1280,720],[1536,864]])test(`七境一屏布局 ${width}x${height}`,async({page})=>{
 await page.setViewportSize({width,height});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 for(const view of ['map','ice','fire','dragon','shadow','sha','fu','tower']){
  await page.goto(`/?secretRealmsPreview=${view}`);
  await expect(page.locator('.secret-screen')).toBeVisible();
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(Array.from(document.images).map(i=>i.decode().catch(()=>{})));await Promise.all(Array.from(document.querySelectorAll('.secret-route,.secret-world-art')).map(e=>{const url=getComputedStyle(e).backgroundImage.slice(5,-2);return new Promise<void>((resolve,reject)=>{const i=new Image();i.onload=()=>resolve();i.onerror=()=>reject(new Error(url));i.src=url;});}));});
  const issues=await page.evaluate(()=>{
   const issues:string[]=[];const root=document.querySelector('.secret-screen')!.getBoundingClientRect();
   for(const e of Array.from(document.querySelectorAll('.secret-screen button,.secret-current-reward,.secret-entry-cost,.secret-map-progress,.secret-map-loot,.secret-pagoda li'))){
    const r=e.getBoundingClientRect();if(!r.width||!r.height)continue;
    if(r.left<root.left-1||r.right>root.right+1||r.top<root.top-1||r.bottom>root.bottom+1)issues.push(`outside: ${e.textContent}`);
   }
   for(const e of Array.from(document.querySelectorAll('.secret-screen,.secret-control,.secret-world-grid,.secret-route'))){if(e.scrollHeight>e.clientHeight+1)issues.push(`overflow: ${e.className} ${e.scrollHeight}/${e.clientHeight}`);}
   const parts=Array.from(document.querySelectorAll('.secret-stage-node>b,.secret-node-loot,.secret-stage-node small')).filter(e=>e.getBoundingClientRect().width>0);
   for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){if(parts[i].parentElement===parts[j].parentElement)continue;const a=parts[i].getBoundingClientRect(),b=parts[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)issues.push(`nodes overlap: ${parts[i].textContent}/${parts[j].textContent}`);}
   for(const i of Array.from(document.images)){if(i.getBoundingClientRect().width&&!i.naturalWidth)issues.push(`image: ${i.src}`);}
   if(document.documentElement.scrollHeight>innerHeight)issues.push('document scroll');return issues;
  });expect(issues,view).toEqual([]);
  if(view==='tower'){await expect(page.locator('.secret-mine-cell')).toHaveCount(49);const b=await page.locator('.secret-mine-board').boundingBox();expect(Math.abs(b!.width-b!.height)).toBeLessThan(1);}
  if(view!=='map'&&view!=='tower'){await expect(page.locator('.secret-stage-node')).toHaveCount(6);await page.getByRole('button',{name:'查看第6层奖励'}).click();await expect(page.getByRole('button',{name:'需先通过前层'})).toBeDisabled();await page.getByRole('button',{name:'查看第1层奖励'}).click();}
  await page.screenshot({path:`../../docs/secret-realms-v2/${view}-${width}x${height}.png`});
 }expect(errors).toEqual([]);
});

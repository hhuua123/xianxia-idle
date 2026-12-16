// node report.cjs live.json qualify-plan.txt qualify.txt > report.html
const fs=require('node:fs');
const assert=require('node:assert/strict');
const [live,plan,adjusted]=process.argv.slice(2);
const b=JSON.parse(fs.readFileSync(live,'utf8'));
const reference=require('./baseline.json');
assert(b.mode==='live' && reference.N===b.N);
const tests=[
  ['cross','关闭压制 · 旧装对常规角色'],['suppress','同组加境界压制'],['stress','关闭压制 · 旧装对极限配装'],
  ['aura','极限配装组加境界压制'],['reverse','换边后低境界一方'],['step','同境界分期突破 · 青云剑宗'],
  ['climb/50/1','问鼎碑 50 层 · 筑基中期五层'],['climb/50/2','问鼎碑 50 层 · 筑基后期五层'],
  ['climb/99/1','问鼎碑 99 层 · 金丹中期五层'],['climb/99/2','问鼎碑 99 层 · 金丹后期五层'],
  ['mifa/pine/1','负松真人 · 练气后期一层'],['mifa/lotus/1','听泉真人 · 练气后期一层'],
  ['mifa/pine/2','负松真人 · 元婴前期一层'],['mifa/lotus/2','听泉真人 · 元婴前期一层'],
  ['forbidden/6','禁地第六重 · 金丹圆满十层'],['furnace/12','玄炉第十二层 · 金丹中期一层'],
  ['daily','六座日常秘境 · 对应配置层级'],['commerce','商盟四守卫 · 各境最后一层'],
  ['arena/qi/2','论剑台 · 练气后期五层'],['arena/foundation/2','论剑台 · 筑基后期五层'],['arena/jindan/2','论剑台 · 金丹后期五层'],
  ['npc','宗门名册 · 各期中位和最强对手'],['demon/0','大境心魔 · 不用丹'],['demon/4','大境心魔 · 4 颗丹'],['demon/8','大境心魔 · 8 颗丹'],
  ['wild','地图普通怪 · 单只'],['elite','地图精英与随从'],['ambush','地图伏击'],['map','十一张地图首领组'],
  ['earlier','界渊 · 元婴前期十层'],['entry','界渊 · 元婴中期一层'],['light','界渊 · 中期十层低养成'],
  ['exit','界渊 · 六宗常规满血'],['worn','界渊 · 六宗常规 75% 血量'],['wolf','界渊 · 六宗常规加灵兽'],
  ['team','界渊 · 再加紫色傀儡'],['gold','界渊 · 低养成加金傀儡'],
];
function results(d,key){
  const rows=d.fights.filter(f=>f.id===key||f.id.startsWith(key+'/'));
  const total=k=>rows.reduce((sum,x)=>sum+x[k],0);
  const median=k=>rows.map(f=>f[k]).sort((a,b)=>a-b)[Math.floor(rows.length/2)];
  assert(rows.length);
  return [total('wins'),total('count'),median('rounds'),median('hp')];
}
function qualification(path){
  return fs.readFileSync(path,'utf8').trim().split(/\r?\n/).map(line=>{
    const [realm,gear,period,scores,bySect]=line.split(' ');
    const [qualified,champion,national]=scores.split('/').map(Number);
    const sects=bySect.split(',').map(Number);
    assert(sects.length===6 && sects.reduce((n,x)=>n+x,0)===qualified);
    assert(qualified>=champion && qualified>=national && qualified<=6*64);
    return [realm,gear,Number(period),qualified,champion,national];
  });
}
const before=qualification(plan),after=qualification(adjusted);
assert.equal(before.length,18);
assert.deepEqual(before.map(r=>r.slice(0,3)),after.map(r=>r.slice(0,3)));
const data={n:b.N,stats:[reference.v1,b.all.map(x=>[x.r,x.s,x.l,x.mean,x.base])],
  races:after.map(([r,t,s,q,c,w],i)=>[r,t,s,before[i][3],q,c,w]),
  tests:tests.map(([id,name])=>{
    const first=reference.proposal[id],last=results(b,id);
    assert.equal(first[1],last[1],id);
    return [name,first,last];
  })};
const template=fs.readFileSync(__dirname+'/curve.html','utf8');
console.log(template.replace('/*DATA*/null',JSON.stringify(data)));

import {
  ART,
  artifactIntentSchema,
  artifactStage,
  artifactStrengthMaterials,
  awakeningOptions,
  insightSource,
  artifactName,
  artifactRealm,
  validArtifacts,
  activeArtifact,
  type ArtifactIntent,
  type ArtifactInstance,
  type ArtifactRune,
} from './artifactRules';
import { clonePlayerState } from './state';
import { addItem, removeItem, countUnlockedItem } from './inventory';
import { unitsToMicros } from './precision';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { rejectAction, succeedAction } from './action';
import type { BattleSeed } from '../types/combat';
import type { PlayerState } from '../types/player';

export const artifactStock = (p: PlayerState, ids: readonly string[] = ART.raw) =>
  ids.map((id) => countUnlockedItem(p, id));
export function selectArtifactMaterials(p: PlayerState, n: number) {
  const stock = artifactStock(p),
    raw = [0, 0, 0, 0];
  for (let k = 0; k < n; k++) {
    const i = stock.indexOf(Math.max(...stock));
    raw[i]++;
    stock[i]--;
  }
  return raw;
}
function spendItems(p: PlayerState, ids: readonly string[], amounts: number[]) {
  for (let i = 0; i < ids.length; i++) {
    let needed = amounts[i];
    for (const stack of p.inventory) {
      if (!needed) break;
      if (stack.locked || stack.itemId !== ids[i]) continue;
      const quantity = Math.min(needed, stack.quantity);
      const result = removeItem(p, stack.instanceId, quantity);
      if (!result.ok) return false;
      p.inventory = result.nextState.inventory;
      needed -= quantity;
    }
    if (needed) return false;
  }
  return true;
}
function startSpirit(p: PlayerState, grade: number, count: number) {
  const cost = unitsToMicros(ART.forgePrices[grade]),
    sets = ART.forgeSets[grade];
  if (
    p.resources.spiritStone < cost ||
    artifactStock(p).some((n) => n < sets) ||
    !spendItems(
      p,
      ART.raw,
      ART.raw.map(() => sets),
    )
  )
    return false;
  p.resources.spiritStone -= cost;
  p.artifacts.job = { grade, remainingMs: ART.forgeMs, left: count };
  return true;
}
/** Only called on a fresh tick snapshot. Queue purchases one furnace at a time. */
export function advanceArtifactTime(p: PlayerState, elapsedMs: number) {
  let ms = Math.min(elapsedMs, 86400000);
  const equipped = activeArtifact(p);
  if (equipped) equipped.warmMs = Math.min(432000000, equipped.warmMs + ms);
  const a = p.artifacts;
  while (a.job && a.job.remainingMs > 0) {
    const job = a.job;
    if (job.remainingMs > ms) {
      job.remainingMs -= ms;
      break;
    }
    ms -= job.remainingMs;
    a.spirits[job.grade]++;
    a.job = null;
    if (job.left > 1 && !startSpirit(p, job.grade, job.left - 1))
      a.job = { grade: job.grade, remainingMs: 0, left: job.left - 1 };
  }
  return p;
}
export const freeWashes = (p: PlayerState) =>
  ART.free - (p.stamina.lastResetDayKey === p.artifacts.day ? p.artifacts.freeUsed : 0);
export function washCost(p: PlayerState, locks: number, n: number) {
  return Math.max(0, n - freeWashes(p)) * ART.wash + ART.lockPrices[locks] * n;
}
export function artifactRefund(x: ArtifactInstance) {
  return {
    raw: x.paid.map((q) => Math.floor((q * 4) / 5)),
    spirits: x.paidSpirit.map((q) => Math.floor((q * 4) / 5)),
  };
}
function rollSlots(
  x: Pick<ArtifactInstance, 'runes' | 'grade' | 'pity'>,
  locks: number[],
  random: () => number,
  first = false,
) {
  const selected = new Set(locks.map((i) => x.runes[i].id));
  let pity = x.pity >= ART.pity - 1;
  return Array.from({ length: x.grade + 1 }, (_, i) => {
    if (locks.includes(i)) return { ...x.runes[i] };
    let grade = 0;
    if (!first) {
      if (pity) {
        grade = x.grade;
        pity = false;
      } else {
        let roll = random() * 100;
        grade = ART.weights[x.grade].findIndex((w) => (roll -= w) < 0);
      }
    }
    const special = grade >= 2 && ![...selected].some((id) => id >= 18) && random() < 0.1;
    const choices = ART.runes.flatMap((_, id) => (id >= 18 === special && !selected.has(id) ? [id] : []));
    const id = choices[Math.floor(random() * choices.length)];
    selected.add(id);
    return { id, grade };
  });
}
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
export function reshapeQuote(
  x: ArtifactInstance,
  c: Pick<ArtifactInstance, 'form' | 'prefix' | 'middle' | 'skill' | 'passive' | 'trigger' | 'branch'>,
) {
  const fees = ART.fees;
  const appearance =
    (c.form !== x.form ? fees.form : 0) + (x.prefix !== c.prefix || x.middle !== c.middle ? fees.rename : 0);
  const effects =
    (c.skill !== x.skill ? fees.skill : 0) +
    (c.passive !== x.passive ? fees.passive : 0) +
    (c.trigger !== x.trigger && x.trigger !== -1 ? fees.trigger : 0) +
    (c.skill >= 0 && x.branches[c.skill] !== -1 && x.branches[c.skill] !== c.branch ? fees.branch : 0);
  const free = x.freeReshape && effects > 0;
  return { free, stones: free ? 0 : appearance + effects, raw: !free && c.skill !== x.skill ? 2 : 0 };
}
export function artifactUpgradeCost(x: ArtifactInstance, type: 'skill' | 'passive' | 'strength') {
  if (type === 'strength') return [ART.strengthPrices[x.grade] * (x.plus >= 5 ? 2 : 1), 0, 0];
  return ART.trainBase[type === 'skill' ? 0 : 1].map(
    (n) => n * 2 ** ((type === 'skill' ? x.level : x.passiveLevel) - 1),
  );
}
export function executeArtifact(
  p: PlayerState,
  serial: number,
  intent: ArtifactIntent,
  seed: BattleSeed,
  now?: number,
) {
  const deny = (message: string) => rejectAction(p, message);
  const parsed = artifactIntentSchema.safeParse(intent);
  if (
    !parsed.success ||
    !validArtifacts(p) ||
    !Number.isSafeInteger(now) ||
    now === undefined ||
    now < 0 ||
    !isValidRngKeyPart(seed.keyHigh) ||
    !isValidRngKeyPart(seed.keyLow)
  )
    return deny('法宝请求无效');
  if (artifactRealm(p) < 0) return deny('结成金丹后方可炼制法宝');
  if (serial !== p.artifacts.serial + 1 || !Number.isSafeInteger(serial))
    return deny('法宝状态已变，请重新确认');
  const c = parsed.data,
    next = clonePlayerState(p),
    a = next.artifacts;
  const x = 'id' in c ? a.list.find((v) => v.id === c.id) : undefined;
  if ('id' in c && !x) return deny('法宝已不存在');
  let nonce = 0,
    stones = 0,
    qi = 0,
    iron = 0,
    rolls = 0;
  const random = () => keyedUniform(seed.keyLow, seed.keyHigh, ++nonce);
  const worn = x?.id === a.equipped;
  const switched =
    c.type === 'equip' ||
    (worn &&
      (c.type === 'accept' ||
        (c.type === 'reshape' &&
          x &&
          (x.skill !== c.skill ||
            x.passive !== c.passive ||
            x.branch !== c.branch ||
            x.trigger !== c.trigger))));
  if (p.travel?.active && (worn || switched)) return deny('请先结束当前游历');
  if (switched) {
    if (now < a.nextSwitchAt) return deny('法宝切换尚在冷却');
    a.nextSwitchAt = now + ART.cooldownMs;
  }
  if (c.type === 'reshape' && x) {
    if (x.locked) return deny('请先解锁法宝再重塑');
    const stage = artifactStage(x);
    if (x.passive < 0 ? c.passive !== -1 : !stage.passives.includes(c.passive))
      return deny('请先觉醒对应被动');
    if (x.skill < 0) {
      if (c.skill !== -1 || c.trigger !== -1 || c.branch !== -1) return deny('请先觉醒神通');
    } else {
      if (!stage.skills.includes(c.skill) || !a.learned.includes(c.skill))
        return deny('神通尚未领悟或本件未达所需阶段');
      if (c.skill < 12 ? !stage.triggers.includes(c.trigger) : c.trigger !== x.trigger)
        return deny('请选择有效的触发方式');
      if (
        c.branch >= ART.skills[c.skill].branches.length ||
        (c.branch >= 0 && x.level !== 5) ||
        (c.branch === -1 && x.branches[c.skill] !== -1)
      )
        return deny('分支需神通五级且不可清空');
    }
  }
  if (c.type === 'craft') {
    if (a.list.length >= ART.limit) return deny('最多持有六件法宝');
    const paid = ART.raw.map(() => ART.craftSets);
    if (!spendItems(next, ART.raw, paid)) return deny('炼制需要四种原料各三份');
    stones = ART.craftPrice;
    const { form, prefix, middle } = c;
    const created: ArtifactInstance = {
      id: a.nextId++,
      form,
      prefix,
      middle,
      skill: -1,
      passive: -1,
      trigger: -1,
      branch: -1,
      level: 0,
      passiveLevel: 0,
      freeReshape: false,
      branches: ART.skills.map(() => -1),
      warmMs: 0,
      steady: 0,
      paid,
      paidSpirit: ART.grades.map(() => 0),
      grade: 0,
      plus: 0,
      locked: false,
      pity: 0,
      candidate: null,
      runes: [],
    };
    a.list.push(created);
  } else if (c.type === 'learn') {
    if (a.learned.includes(c.skill)) return deny('已领悟此神通');
    const { ready, label } = insightSource(p, c.skill);
    if (!ready) return deny('领悟条件未达成 · ' + label);
    const source = ART.skills[c.skill].source;
    if (source <= 1) next.sect.contribution -= ART.fees.learn;
    if (source === 3) a.travelPicks++;
    a.learned.push(c.skill);
  } else if (c.type === 'fire') {
    const g = a.fire + 1;
    if (g > artifactRealm(p)) return deny('尚未达到下一阶丹火所需的境界');
    if (
      !spendItems(
        next,
        ART.fuel,
        ART.fuel.map(() => ART.fireSets[g]),
      )
    )
      return deny('丹火材料不足');
    a.fire = g;
    stones = ART.firePrices[g];
  } else if (c.type === 'resumeForge' || c.type === 'cancelForge') {
    if (!a.job || a.job.remainingMs !== 0) return deny('没有待开炉的队列');
    if (c.type === 'cancelForge') a.job = null;
    else if (!startSpirit(next, a.job.grade, a.job.left)) return deny('本炉灵石或原料不足');
  } else if (c.type === 'forge') {
    if (!c.grade || a.fire < c.grade || (p.forging?.rank ?? 0) < c.grade + 1)
      return deny('需对应丹火与炼器品级');
    if (a.job || p.forging?.job || p.foundry?.job) return deny('炼器炉正在使用');
    if (!startSpirit(next, c.grade, c.count)) return deny('本炉灵石或原料不足');
  } else if (x) {
    switch (c.type) {
      case 'awaken': {
        if (x[c.slot] !== -1) return deny('本件此槽已觉醒');
        if (!awakeningOptions(a, x, c.slot).includes(c.choice)) return deny('本件未达觉醒条件或选项未开放');
        x[c.slot] = c.choice;
        if (c.slot === 'skill') {
          if (!a.learned.includes(c.choice)) a.learned.push(c.choice);
          x.level = 1;
          x.trigger = c.choice < 12 ? 0 : -1;
        } else x.passiveLevel = 1;
        break;
      }
      case 'equip':
        a.equipped = worn ? null : x.id;
        break;
      case 'lock':
        x.locked = !x.locked;
        break;
      case 'salvage': {
        if (x.locked || worn || x.candidate) return deny('请先卸下、解锁并处理候选器纹');
        const r = artifactRefund(x);
        for (const [i, n] of r.raw.entries())
          if (n) {
            const result = addItem(next, ART.raw[i], n);
            if (!result.ok) return deny('纳戒空间不足');
            next.inventory = result.nextState.inventory;
            next.inventoryNextId = result.nextState.inventoryNextId;
          }
        r.spirits.forEach((n, i) => (a.spirits[i] += n));
        a.list = a.list.filter((v) => v.id !== x.id);
        break;
      }
      case 'reshape': {
        const quote = reshapeQuote(x, c);
        stones = quote.stones;
        if (sum(c.raw) !== quote.raw || !spendItems(next, ART.raw, c.raw))
          return deny('改换神通需任意两份法宝原料');
        const { form, prefix, middle, skill, passive, trigger, branch } = c;
        if (
          [
            form === x.form,
            prefix === x.prefix,
            middle === x.middle,
            skill === x.skill,
            passive === x.passive,
            trigger === x.trigger,
            branch === x.branch,
          ].every(Boolean)
        )
          return deny('尚未改动配置');
        Object.assign(x, { form, prefix, middle, skill, passive, trigger, branch });
        if (skill >= 0) x.branches[skill] = branch;
        if (quote.free) x.freeReshape = false;
        break;
      }
      case 'skill':
      case 'passive':
      case 'strength': {
        [stones, qi, iron] = artifactUpgradeCost(x, c.type);
        if (c.type === 'strength') {
          if (x.plus >= 10) return deny('已达本阶上限');
          const needed = artifactStrengthMaterials(x);
          if (needed.some((n, i) => c.raw[i] !== n)) return deny('强化用量已变，请重新确认');
          if (!spendItems(next, ART.raw, needed)) return deny('强化材料不足，四种原料各需 ' + needed[0] + ' 份');
          if (x.grade) {
            if (!a.spirits[x.grade]) return deny('请先炼制本阶灵髓');
            a.spirits[x.grade]--;
            x.paidSpirit[x.grade]++;
          }
          needed.forEach((n, i) => (x.paid[i] += n));
          x.plus++;
          if (!x.runes.length && artifactStage(x).runeCount) x.runes = rollSlots(x, [], random, true);
        } else {
          const k = c.type === 'skill' ? 'level' : 'passiveLevel';
          if (!x[k]) return deny('请先觉醒');
          const stage = artifactStage(x);
          if (x[k] >= (c.type === 'skill' ? stage.skillCap : stage.passiveCap))
            return deny('已达本阶段修炼上限');
          x[k]++;
        }
        break;
      }
      case 'ascend': {
        const g = x.grade + 1;
        if (
          x.plus !== 10 ||
          x.candidate ||
          g > artifactRealm(p) ||
          a.fire < g ||
          (p.forging?.rank ?? 0) < g + 1
        )
          return deny('需满强化、元婴、紫火、二品炼器并处理候选器纹');
        const paid = ART.raw.map(() => ART.ascendSets[x.grade]);
        if (!spendItems(next, ART.raw, paid)) return deny('升华材料不足');
        stones = ART.ascendPrices[x.grade];
        paid.forEach((n, i) => (x.paid[i] += n));
        x.grade = g;
        x.freeReshape = true;
        x.plus = 0;
        x.pity = 0;
        x.runes = rollSlots(
          x,
          x.runes.map((_, i) => i),
          random,
          true,
        );
        break;
      }
      case 'wash': {
        if (
          x.candidate ||
          new Set(c.locks).size !== c.locks.length ||
          c.locks.length >= x.runes.length ||
          c.locks.some((i) => !x.runes[i])
        )
          return deny('请处理候选或解除锁定');
        if (
          c.minimum > x.grade ||
          (c.target >= 18 && (x.grade < 2 || c.locks.some((i) => x.runes[i].id >= 18))) ||
          c.locks.some((i) => x.runes[i].id === c.target) ||
          (c.count > 1 && c.target < 0)
        )
          return deny('目标器纹不可达');
        if (a.day !== p.stamina.lastResetDayKey) {
          a.day = p.stamina.lastResetDayKey;
          a.freeUsed = 0;
        }
        for (let k = 1; k <= c.count; k++) {
          const fee = washCost(p, c.locks.length, k);
          if (fee > c.budget || unitsToMicros(fee) > p.resources.spiritStone) break;
          stones = fee;
          rolls = k;
          const candidate: ArtifactRune[] = rollSlots(x, c.locks, random);
          x.candidate = candidate;
          x.pity = candidate.some((r, i) => !c.locks.includes(i) && r.grade === x.grade) ? 0 : x.pity + 1;
          if (candidate.some((r, i) => !c.locks.includes(i) && r.id === c.target && r.grade >= c.minimum))
            break;
        }
        if (!rolls) return deny('洗炼预算或灵石不足');
        a.freeUsed = Math.min(ART.free, a.freeUsed + rolls);
        break;
      }
      case 'accept':
      case 'discard':
        if (!x.candidate) return deny('暂无候选器纹');
        if (c.type === 'accept') x.runes = x.candidate;
        x.candidate = null;
        break;
    }
  }
  if (next.resources.spiritStone < unitsToMicros(stones)) return deny('灵石不足');
  if (next.spiritQi < qi || next.resources.iron < unitsToMicros(iron)) return deny('灵气或玄铁不足');
  next.resources.spiritStone -= unitsToMicros(stones);
  next.resources.iron -= unitsToMicros(iron);
  next.spiritQi -= qi;
  a.serial = serial;
  if (!validArtifacts(next)) return deny('法宝数据异常');
  return succeedAction(next, {
    type: c.type,
    serial,
    stones,
    qi,
    iron,
    rolls,
    name: x ? artifactName(x) : undefined,
  });
}

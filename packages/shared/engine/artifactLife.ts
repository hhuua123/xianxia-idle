import {treeBonus} from './gardenEffects';
import type { PlayerState, CaveFacilityId } from '../types/player';
import { getArtifactBuild, runeValue, type ArtifactBuild } from './artifactRules';

// IDs follow the shared catalog. Rates stay in integer basis points through settlement.
type Build = ArtifactBuild | undefined;
function passive(b: Build, id: number, start: number, step = 100) {
  return b?.passive === id ? start + (b.passiveLevel - 1) * step : 0;
}
function rune(b: Build, id: number) {
  const r = b?.runes.find((r) => r.id === id);
  return r ? Math.round(100 * runeValue(r)) : 0;
}
function skill(b: Build, id: number, start: number, step = 100, first?: number, second?: number) {
  if (b?.skill !== id) return 0;
  if (b.level === 5) {
    if (b.branch === 0 && first !== undefined) return first;
    if (b.branch === 1 && second !== undefined) return second;
  }
  return start + step * (b.level - 1);
}

export function artifactPayment(base: number, discountBp: number, refundBp = 0) {
  if (base === 0) return { paid: 0, refund: 0, saved: 0 };
  const cost = BigInt(base);
  const paid = Math.max(1, Number((cost * BigInt(10000 - Math.min(1500, discountBp)) + 9999n) / 10000n));
  const refund = Math.min(
    Number((BigInt(paid) * BigInt(refundBp)) / 10000n),
    paid - Number((cost * 4n + 4n) / 5n),
  );
  return { paid, refund, saved: base - paid + refund };
}

export function artifactTribulationBonus(p: PlayerState) {
  const b = getArtifactBuild(p);
  return Math.min(500, passive(b, 22, 200, 50) + rune(b, 14)) / 10000;
}

export function artifactGongfa(p: PlayerState, cost: number) {
  const b = getArtifactBuild(p);
  return artifactPayment(cost, passive(b, 21, 300, 50) + rune(b, 13) + skill(b, 14, 0, 0, 0, 200));
}

export function artifactTraining(p: PlayerState, cost: number, crossed: boolean) {
  const b = getArtifactBuild(p);
  return artifactPayment(
    cost,
    passive(b, 23, 500) + rune(b, 15),
    skill(b, 18, 300, 100, 900, crossed ? 1200 : undefined),
  );
}

export function artifactForging(p: PlayerState, iron: number, rent: number) {
  const b = getArtifactBuild(p);
  return {
    iron: artifactPayment(iron, passive(b, 17, 500) + rune(b, 11), skill(b, 13, 400, 100, 1000)),
    rent: artifactPayment(rent, 0, skill(b, 13, 0, 0, 0, 1000)),
  };
}

export function artifactAlchemy(p: PlayerState, herb: number) {
  const b = getArtifactBuild(p);
  const steady = b?.skill === 12 && b.level === 5 && b.branch === 1;
  const flame = treeBonus(p,'flame')*100;
  const chance = Math.min(10000,flame+skill(b, 12, 2000, 500, 2500, 0));
  const extra = Math.max(flame?1:0,skill(b, 12, 1, 0, 2));
  return {
    herb: artifactPayment(herb, passive(b, 16, 500) + rune(b, 10)),
    chance,
    extra,
    steady,
    max: 12 + extra,
  };
}

/** Mutate only a transaction's clone, exactly once as a new furnace starts. */
export function beginArtifactBatch(p: PlayerState, plan: ReturnType<typeof artifactAlchemy>, rollBp: number) {
  if (!plan.steady) return rollBp < plan.chance ? plan.extra : 0;
  const instance = p.artifacts.list.find((item) => item.id === p.artifacts.equipped)!;
  instance.steady = (instance.steady + 1) % 2;
  return instance.steady === 0 || rollBp < treeBonus(p,'flame')*100 ? 1 : 0;
}

export function artifactQiBp(p: PlayerState) {
  const b = getArtifactBuild(p);
  return Math.min(2500, passive(b, 19, 500) + rune(b, 12) + skill(b, 14, 400, 100, 1000));
}

export function artifactCaveBp(p: PlayerState, id: CaveFacilityId) {
  const b = getArtifactBuild(p);
  let bp = passive(b, 18, 400) + rune(b, 17);
  if (id === 'garden') bp += skill(b, 15, 600, 150, 1500, 900);
  if (id === 'forest') bp += skill(b, 15, 0, 0, 0, 900);
  if (id === 'mine') bp += skill(b, 16, 500, 100, 1500, 0);
  if (id === 'vein') bp += skill(b, 16, 500, 100, 0, 1500);
  return Math.min(2500, bp);
}

export function artifactCultivationBp(p: PlayerState, tokenSeconds?: number) {
  const b = getArtifactBuild(p);
  const token =
    tokenSeconds === undefined
      ? 0
      : skill(
          b,
          17,
          300,
          100,
          tokenSeconds >= 3600 ? 1000 : undefined,
          tokenSeconds < 3600 ? 1000 : undefined,
        );
  return Math.min(1000, passive(b, 20, 300, 50) + token);
}

export function artifactTravelWeights(p: PlayerState, weights: readonly number[]) {
  const b = getArtifactBuild(p);
  const treasure = rune(b, 16);
  return weights.map((weight, index) => {
    if (index !== 8 && index !== 9) return weight;
    const boost = index === 8 ? skill(b, 19, 1000, 250, 3500, 0) : skill(b, 19, 1000, 250, 0, 5000);
    return (weight * (10000 + Math.min(6000, treasure + boost))) / 10000;
  });
}

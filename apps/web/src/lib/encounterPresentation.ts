import { CULTIVATION_MICROS_PER_POINT, resourceUnits, type ResourceId } from '@xianxia/shared';
import { formatGameNumber } from '../utils/formatNumber';

interface EncounterReceipt {
  encounterInstanceId: number;
  resultText: string;
  resourcesGainedMicro?: Partial<Record<ResourceId, number>>;
  cultivationGainedMicro?: number;
  buff?: { efficiencyRate: number; durationSeconds: number };
}

const resourceNames: Record<ResourceId, string> = {
  food: '灵粮',
  wood: '灵木',
  iron: '玄铁',
  herb: '灵草',
  rawOre: '原石',
  spiritStone: '灵石',
};

export function isEncounterReceipt(value: unknown, instanceId: number): value is EncounterReceipt {
  if (!value || typeof value !== 'object') return false;
  if (!('encounterInstanceId' in value) || value.encounterInstanceId !== instanceId ||
      !('resultText' in value) || typeof value.resultText !== 'string') return false;
  if ('resourcesGainedMicro' in value && (!value.resourcesGainedMicro ||
      typeof value.resourcesGainedMicro !== 'object' ||
      !Object.entries(value.resourcesGainedMicro).every(([key, amount]) =>
        Object.hasOwn(resourceNames, key) && Number.isSafeInteger(amount) && amount > 0)))
    return false;
  if ('cultivationGainedMicro' in value && (typeof value.cultivationGainedMicro !== 'number' ||
      !Number.isSafeInteger(value.cultivationGainedMicro) || value.cultivationGainedMicro < 0))
    return false;
  return !('buff' in value) || value.buff === undefined || (value.buff !== null &&
    typeof value.buff === 'object' && 'efficiencyRate' in value.buff &&
    Number.isFinite(value.buff.efficiencyRate) && 'durationSeconds' in value.buff &&
    Number.isSafeInteger(value.buff.durationSeconds));
}

export function formatEncounterReceipt(detail: EncounterReceipt) {
  const gains = Object.entries(detail.resourcesGainedMicro ?? {}).map(([key, amount]) =>
    `${resourceNames[key as ResourceId]} +${formatGameNumber(resourceUnits(amount))}`,
  );
  if (detail.cultivationGainedMicro)
    gains.push(`修为 +${formatGameNumber(detail.cultivationGainedMicro / CULTIVATION_MICROS_PER_POINT)}`);
  if (detail.buff)
    gains.push(`修炼效率 ×${detail.buff.efficiencyRate}，持续 ${detail.buff.durationSeconds / 60} 分钟（覆盖刷新）`);
  return gains.length ? `${detail.resultText} ${gains.join('；')}` : detail.resultText;
}

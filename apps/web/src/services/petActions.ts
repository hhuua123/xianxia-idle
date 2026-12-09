import { executePetAction, type PetAction } from '@xianxia/shared';

export type PetReceipt = NonNullable<ReturnType<typeof executePetAction>['detail']>;
export type PetActionOutcome =
  | {kind: 'confirmed'; actionId: number; version: number; receipt: PetReceipt; reason?: never}
  | {kind: 'rejected'; actionId: number; version: number; receipt?: never; reason: string};

export interface UnconfirmedPetAction {
  action: PetAction;
  baseVersion: number;
  observedVersion: number | null;
  requestId?: string;
}

const natural = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const itemCounts = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.values(value).every(natural);

export function matchPetReceipt(action: PetAction, value: unknown): PetReceipt | undefined {
  const receipt = value as Partial<PetReceipt> | undefined;
  const maxCount = 'quantity' in action.command && ['train','absorb','v3Train','v3Absorb','v3Refine'].includes(action.command.type) ? action.command.quantity : 1;
  if (receipt?.kind === 'pet-action' && receipt.actionId === action.actionId &&
    receipt.priceVersion === action.priceVersion && receipt.command === action.command.type && receipt.petQuote === action.petQuote &&
    natural(receipt.count) && receipt.count! > 0 && receipt.count! <= maxCount &&
    receipt.cost && natural(receipt.cost.qi) && natural(receipt.cost.stones) && itemCounts(receipt.cost.items) &&
    itemCounts(receipt.grant) && Array.isArray(receipt.claimIds) &&
    receipt.claimIds.every(id => typeof id === 'string') &&
    (receipt.stopReason === null || typeof receipt.stopReason === 'string') &&
    (receipt.activePetId === null || (natural(receipt.activePetId) && receipt.activePetId! > 0)))
    return receipt as PetReceipt;
}

import { executePetAction, type PetAction } from '@xianxia/shared';

export { createPetAction as buildPetAction } from '@xianxia/shared';

export type PetReceipt = NonNullable<ReturnType<typeof executePetAction>['detail']>;
export interface PetActionOutcome {
  actionId: number;
  version: number;
  receipt?: PetReceipt;
  reason?: string;
}

export function matchPetReceipt(action: PetAction, value: unknown): PetReceipt | undefined {
  const receipt = value as Partial<PetReceipt> | undefined;
  if (receipt?.kind === 'pet-action' && receipt.actionId === action.actionId &&
    receipt.priceVersion === action.priceVersion && receipt.command === action.command.type &&
    Number.isSafeInteger(receipt.count) && receipt.count! > 0)
    return receipt as PetReceipt;
}

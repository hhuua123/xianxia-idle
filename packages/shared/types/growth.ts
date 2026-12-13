export interface CompanionState {
  id: string;
  level: number;
  experience: number;
  friendship: number;
}
export interface CompanionsState {
  owned: CompanionState[];
  activeIds: string[];
}

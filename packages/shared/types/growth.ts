export interface NatalArtifactState {
  unlocked: boolean;
  name: string;
  level: number;
  experience: number;
}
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

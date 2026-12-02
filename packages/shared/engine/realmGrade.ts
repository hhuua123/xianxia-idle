import rows from '../config/realmGrades.json';
import { deepFreeze } from './configValidate';

export type RealmGrade = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type DisplayRealmId = 'mortal' | 'body' | 'qi' | 'foundation' | 'jindan' | 'yuanying' |
  'huashen' | 'lianxu' | 'heti' | 'dacheng' | 'dujie';

export const REALM_GRADES = deepFreeze(rows.map((row) => ({
  ...row, grade: row.grade as RealmGrade, realmIds: row.realmIds as DisplayRealmId[],
})));
const byRealm = new Map(REALM_GRADES.flatMap((row) => row.realmIds.map((id) => [id, row] as const)));

export function isRealmGrade(value: unknown): value is RealmGrade {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < REALM_GRADES.length;
}

export function getRealmGrade(grade: unknown) {
  return isRealmGrade(grade) ? REALM_GRADES[grade] : undefined;
}

export function getRealmGradeById(id: string) {
  return byRealm.get(id as DisplayRealmId);
}

export function realmGradeName(grade: RealmGrade | null) {
  return grade === null ? '通用' : getRealmGrade(grade)?.gradeLabel;
}

import schedule from '../config/tournamentPrizes.json';
import { getPojingPillForRealm } from './config';
import { SECT_PROGRESSION } from './sectProgressionConfig';
import { getTournamentSize, type TournamentPrize, type TournamentScope, type TournamentTrack } from './sectTournament';
import type { RealmId } from '../types/player';

export function tournamentPrizeRows(scope: TournamentScope, track: TournamentTrack, realm: RealmId) {
  const size = getTournamentSize(scope, track);
  const tracks: Partial<Record<TournamentTrack, typeof schedule.tracks.sect.qi>> = schedule.tracks[scope];
  const config = tracks[track];
  if (!size || !config) return [];
  const { stoneScale, tokenRanks } = config;
  // A promotion between the internal and national competitions retains the old
  // bracket and prize amounts, but the pill must be usable in the new realm.
  const pill = getPojingPillForRealm(realm);
  if (!pill || (realm !== 'qi' && realm !== 'foundation' && realm !== 'jindan' && realm !== 'yuanying')) return [];
  let from = 1;
  const rows: { from: number; to: number; prize: TournamentPrize }[] = [];
  for (const { maxRank, stones, pills } of schedule.ranks) {
    if (from > size) break;
    const to = Math.min(maxRank, size);
    const items = pills ? [{ itemId: pill.id, quantity: pills }] : [];
    const index = tokenRanks.findIndex(limit => to <= limit);
    if (index >= 0) {
      const itemId = schedule.tokens[index];
      if (!SECT_PROGRESSION.retreat.tokens[itemId]) throw Error('大比闭关令无效');
      items.push({ itemId, quantity: 1 });
    }
    rows.push({ from, to, prize: { pillRealm: realm, stones: stones * stoneScale, items } });
    from = to + 1;
  }
  return rows;
}

import type { TournamentMatch, TournamentRecord } from '@xianxia/shared';
import { tournamentArt } from './tournamentArt';
import { describeEntrant, matchesByRound, playerSlotOf, roundCount, roundName, type EntrantView } from './tournamentModel';

export interface BracketReveal {
  /** 已完整揭晓的轮数 */
  resolvedRounds: number;
  /** 当前轮玩家对局已揭晓 */
  playerDone: boolean;
  /** 刚揭晓的一轮，用于波浪动画 */
  waveRound?: number;
  /** 本轮爆冷对局（winners 下标） */
  upsets?: ReadonlySet<number>;
}

export function isRevealed(record: TournamentRecord, match: TournamentMatch, reveal: BracketReveal) {
  return match.round < reveal.resolvedRounds ||
    (match.round === reveal.resolvedRounds && reveal.playerDone && match.slots.includes(playerSlotOf(record)));
}

function Seat({
  entrant,
  state,
  wave,
}: {
  entrant?: EntrantView;
  state: 'pending' | 'won' | 'lost';
  wave?: number;
}) {
  if (!entrant)
    return (
      <span className="tb-seat is-unknown">
        <span className="tb-avatar" aria-hidden="true" />
        <span className="tb-name">待定</span>
      </span>
    );
  return (
    <span
      className={`tb-seat is-${state}${entrant.isPlayer ? ' is-player' : ''}${wave !== undefined ? ' is-wave' : ''}`}
      style={wave !== undefined ? { animationDelay: `${Math.min(wave, 24) * 50}ms` } : undefined}
      title={`${entrant.name} · ${entrant.sectName} · ${entrant.realm} · 战力 ${entrant.power.toLocaleString('zh-CN')}`}
    >
      {entrant.avatar ? <img className="tb-avatar" src={entrant.avatar} alt="" /> : <span className="tb-avatar" aria-hidden="true" />}
      <span className="tb-name">{entrant.name}</span>
    </span>
  );
}

export function BracketMatch({
  record,
  match,
  reveal,
  order,
}: {
  record: TournamentRecord;
  match: TournamentMatch;
  reveal: BracketReveal;
  order: number;
}) {
  const visible = match.round <= reveal.resolvedRounds;
  const done = isRevealed(record, match, reveal);
  const wave = reveal.waveRound === match.round ? order : undefined;
  const upset = done && reveal.upsets?.has(match.index);
  return (
    <div
      className={`tb-match${done ? ' is-done' : ''}${upset ? ' is-upset' : ''}${match.bronze ? ' is-bronze' : ''}`}
      data-match={match.index}
    >
      {match.slots.map((slot) => (
        <Seat
          key={slot}
          entrant={visible ? describeEntrant(record, slot) : undefined}
          state={!done ? 'pending' : match.winner === slot ? 'won' : 'lost'}
          wave={wave}
        />
      ))}
      {upset && <span className="tb-upset-tag">爆冷</span>}
    </div>
  );
}

/** 桌面长卷：左右对称，每列一轮，向中央冠军台汇聚。 */
export function TournamentBracket({ record, reveal }: { record: TournamentRecord; reveal: BracketReveal }) {
  const size = record.entrants.length;
  const rounds = matchesByRound(record);
  const last = roundCount(size) - 1;
  const final = rounds[last].find((m) => !m.bronze)!;
  const bronze = rounds[last].find((m) => m.bronze)!;
  const finalDone = isRevealed(record, final, reveal);
  const champion = finalDone ? describeEntrant(record, final.winner) : undefined;
  const scroll = tournamentArt('bracketScroll');
  const dais = tournamentArt('championDais');
  const side = (half: 0 | 1) =>
    rounds.slice(0, last).map((list, round) => {
      const half_ = list.length / 2;
      const part = list.slice(half * half_, (half + 1) * half_);
      return (
        <div className="tb-col" key={round} data-round={round}>
          <span className="tb-col-title">{roundName(size, round)}</span>
          <div className="tb-col-body">
            {part.map((m, i) => (
              <BracketMatch key={m.index} record={record} match={m} reveal={reveal} order={i + half * half_} />
            ))}
          </div>
        </div>
      );
    });
  return (
    <div
      className={`tb-bracket${scroll ? ' has-scroll' : ''}`}
      style={scroll ? { ['--tb-scroll' as string]: `url(${scroll})` } : undefined}
      data-size={size}
      aria-label="对阵图"
    >
      <div className="tb-side is-left">{side(0)}</div>
      <div className="tb-center">
        <div className={`tb-throne${champion ? ' has-champion' : ''}${dais ? ' has-dais' : ''}`}>
          {champion?.avatar && <img className="tb-face" src={champion.avatar} alt="" />}
          {dais && <img className="tb-dais" src={dais} alt="" aria-hidden="true" />}
          {champion ? (
            <>
              <strong>{champion.name}</strong>
              <small>{champion.sectName}</small>
            </>
          ) : (
            <span>魁首待定</span>
          )}
        </div>
        <span className="tb-col-title">决赛</span>
        <BracketMatch record={record} match={final} reveal={reveal} order={0} />
        <span className="tb-col-title">季军赛</span>
        <BracketMatch record={record} match={bronze} reveal={reveal} order={1} />
      </div>
      <div className="tb-side is-right">{side(1).reverse()}</div>
    </div>
  );
}

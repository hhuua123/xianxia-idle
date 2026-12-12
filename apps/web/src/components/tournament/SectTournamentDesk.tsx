import { playerAvatarPath } from '@xianxia/shared';
import { usePlayerProfile } from '../../hooks/usePlayerName';
import { useMemo, useState } from 'react';
import {
  getTournamentEntryPlan,
  getTournamentSize,
  getTournamentTrack,
  hasChuanguoQualification,
  type PlayerState,
  type TournamentRecord,
  type TournamentScope,
  type TournamentTrack,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type ActionFeedback } from '../../stores/gameStore';
import { SealBadge, SealButton } from '../game';
import { TournamentStage } from './TournamentStage';
import './tournament.css';
import { RANK_TOKENS, artBackground, tournamentArt } from './tournamentArt';
import {
  SCOPE_NAMES,
  TRACK_NAMES,
  dayLabel,
  exitLabel,
  isFinished,
  readProgress,
  roundCount,
  topTen,
} from './tournamentModel';

type Tab = TournamentScope | 'board';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'sect', label: '内部大比' },
  { id: 'chuanguo', label: '川国大比' },
  { id: 'board', label: '上届榜单' },
];

/** 本范围今天应报的场次：川国练气 / 筑基按当日资格场次，否则按当前境界。 */
export function tournamentTrackFor(player: PlayerState, scope: TournamentScope): TournamentTrack | undefined {
  const sectRecord = player.sect.tournaments?.sect;
  if (scope === 'chuanguo' && sectRecord && hasChuanguoQualification(sectRecord, sectRecord.track, player.sect.dayIndex))
    return sectRecord.track;
  const track = getTournamentTrack(player.realm.realmId);
  return track && getTournamentSize(scope, track) ? track : undefined;
}

/** 执法堂今日是否还有内部大比未报（建筑红点用）。 */
export function hasTournamentToday(player: PlayerState): boolean {
  const track = tournamentTrackFor(player, 'sect');
  return !!track && getTournamentEntryPlan(player, 'sect', track).ok;
}

function Podium({ record }: { record: TournamentRecord }) {
  return (
    <ol className="td-podium">
      {topTen(record).slice(0, 3).map((entrant, i) => (
        <li key={entrant.slot} className={entrant.isPlayer ? 'is-player' : undefined}>
          <span className={`td-token${artBackground(RANK_TOKENS[i]).className}`} style={artBackground(RANK_TOKENS[i]).style} data-rank={i + 1}>
            {['魁', '亚', '季'][i]}
          </span>
          {entrant.avatar && <img src={entrant.avatar} alt="" />}
          <strong>{entrant.name}</strong>
          <small>{entrant.sectName}</small>
        </li>
      ))}
    </ol>
  );
}

function Board({ record, scope }: { record?: TournamentRecord; scope: TournamentScope }) {
  if (!record)
    return (
      <section className="td-board" aria-label={`${SCOPE_NAMES[scope]}榜单`}>
        <h4>{SCOPE_NAMES[scope]}</h4>
        <p className="sect-intro">尚无届次记录。</p>
      </section>
    );
  return (
    <section className="td-board" aria-label={`${SCOPE_NAMES[scope]}榜单`}>
      <h4>
        {SCOPE_NAMES[scope]} · {TRACK_NAMES[record.track]} <small>{dayLabel(record.dayKey)}</small>
      </h4>
      <ol>
        {topTen(record).map((entrant, i) => (
          <li key={entrant.slot} className={entrant.isPlayer ? 'is-player' : undefined}>
            <span className="td-rank">{i + 1}</span>
            {entrant.avatar ? <img src={entrant.avatar} alt="" /> : <span className="td-avatar" aria-hidden="true" />}
            <strong>{entrant.name}</strong>
            <small>{entrant.sectName}</small>
          </li>
        ))}
      </ol>
      {record.playerRank > 10 && <p className="td-mine">你：第 {record.playerRank} 名</p>}
    </section>
  );
}

const BLOCK_TEXT: Record<string, string> = {
  tournament_already_entered: '今日已参赛',
  chuanguo_not_qualified: '需当日内部大比前八',
  tournament_track_unavailable: '当前境界不设此场',
  not_in_sect: '尚未拜入宗门',
  invalid_sect_state: '宗门数据异常',
};

/** 执法堂 · 宗门大比：报名台、观看与上届榜单。 */
export function SectTournamentDesk({ player, notify }: { player: PlayerState; notify: (r: ActionFeedback) => void }) {
  const act = useGameStore((s) => s.sectAction);
  const [tab, setTab] = useState<Tab>(() =>
    hasChuanguoQualification(player.sect.tournaments?.sect, player.sect.tournaments?.sect?.track ?? 'qi', player.sect.dayIndex) &&
      player.sect.tournaments?.chuanguo?.dayKey !== player.sect.dayIndex ? 'chuanguo' : 'sect');
  const [watching, setWatching] = useState<TournamentScope | null>(null);
  const [busy, setBusy] = useState(false);
  const profile = usePlayerProfile();
  const records = useMemo(() => {
    const source = player.sect.tournaments ?? {};
    const display = (record?: TournamentRecord) => record && profile
      ? { ...record, playerUnit: { ...record.playerUnit, portrait: playerAvatarPath(profile.avatarId), name: profile.displayName } }
      : record;
    return { sect: display(source.sect), chuanguo: display(source.chuanguo) };
  }, [player.sect.tournaments, profile]);
  const today = player.sect.dayIndex;
  const stageRecord = watching && records[watching]?.dayKey === today ? records[watching] : undefined;

  const enter = async (scope: TournamentScope, track: TournamentTrack) => {
    setBusy(true);
    const result = await settledLocalAction(act({ type: 'tournament', scope, track }));
    setBusy(false);
    if (!result.ok && !result.pending) return notify(result);
    setWatching(scope);
  };

  const scopePanel = (scope: TournamentScope) => {
    const track = tournamentTrackFor(player, scope);
    const record = records[scope];
    const todayRecord = record?.dayKey === today ? record : undefined;
    const plan = track ? getTournamentEntryPlan(player, scope, track) : { ok: false as const, reason: 'tournament_track_unavailable' };
    const size = track ? getTournamentSize(scope, track) : undefined;
    const finished = todayRecord ? isFinished(todayRecord, readProgress(todayRecord)) : false;
    return (
      <div className="td-desk">
        <section className="td-card" aria-label="场次">
          <span className="td-kicker">{SCOPE_NAMES[scope]}</span>
          <h4>{track ? TRACK_NAMES[track] : '暂无对应场次'}</h4>
          {size && <p>{size} 人 · {roundCount(size)} 轮 · 单败淘汰 · 随机抽签 · 另设季军赛</p>}
          <p className="td-rule">
            {scope === 'sect'
              ? '本宗同境界弟子同台，前八可当日报名川国大比。'
              : '六派同境界弟子同台。练气、筑基需当日内部大比前八；金丹直接报名。'}
          </p>
          <div className="td-status">
            今日 ·{' '}
            {todayRecord ? (
              <SealBadge variant={todayRecord.playerRank <= 10 ? 'gold' : 'jade'}>
                第 {todayRecord.playerRank} 名 · {exitLabel(todayRecord)}
              </SealBadge>
            ) : plan.ok ? (
              <SealBadge variant="cinnabar">未报名</SealBadge>
            ) : (
              <SealBadge variant="ink">{BLOCK_TEXT[plan.reason] ?? '暂不可报名'}</SealBadge>
            )}
          </div>
          {todayRecord ? (
            <SealButton onClick={() => setWatching(scope)}>{finished ? '重看本场' : '继续观看'}</SealButton>
          ) : (
            <SealButton
              variant="gold"
              className="td-drum"
              disabled={!plan.ok || !track || busy}
              onClick={() => track && enter(scope, track)}
            >
              {tournamentArt('warDrum') && <img className="td-drum-icon" src={tournamentArt('warDrum')} alt="" aria-hidden="true" />}
              击鼓报名
            </SealButton>
          )}
        </section>
        <section className="td-last" aria-label="上届前三">
          <span className="td-kicker">{record ? `上届 · ${dayLabel(record.dayKey)}` : '上届'}</span>
          {record ? (
            <>
              <Podium record={record} />
              <p className="td-mine">你：第 {record.playerRank} 名</p>
            </>
          ) : (
            <p className="sect-intro">尚无届次记录，报名后即开赛，一口气打到决出魁首。</p>
          )}
        </section>
      </div>
    );
  };

  return (
    <>
      <h3>宗门大比</h3>
      <nav className="td-tabs" aria-label="大比事务">
        {TABS.map((entry) => (
          <button key={entry.id} type="button" aria-pressed={tab === entry.id} onClick={() => setTab(entry.id)}>
            {entry.label}
          </button>
        ))}
      </nav>
      {tab === 'board' ? (
        <div className="td-boards">
          <Board record={records.sect} scope="sect" />
          <Board record={records.chuanguo} scope="chuanguo" />
        </div>
      ) : (
        scopePanel(tab)
      )}
      {stageRecord && (
        <TournamentStage
          key={`${stageRecord.scope}:${stageRecord.dayKey}:${stageRecord.seed[0]}`}
          record={stageRecord}
          onClose={() => setWatching(null)}
          onQualify={
            stageRecord.scope === 'sect' && stageRecord.qualifiesChuanguo && records.chuanguo?.dayKey !== today &&
              stageRecord.dayKey === today
              ? () => { setWatching(null); setTab('chuanguo'); }
              : undefined
          }
        />
      )}
    </>
  );
}

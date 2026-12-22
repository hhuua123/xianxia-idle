import { SectDiscipleDesk } from '../disciples/DiscipleTournament';
import { GameButton } from '../game/GameButton';
import { playerAvatarPath, TOURNAMENT_PUPPET_BP } from '@xianxia/shared';
import { usePlayerProfile } from '../../hooks/usePlayerName';
import { useMemo, useState } from 'react';
import {
  TOURNAMENT_COMBAT_VERSION,
  discipleCandidates, getTournamentEntryPlan,
  getTournamentSize,
  getTournamentTrack,
  hasChuanguoQualification,
  type PlayerState,
  type TournamentRecord,
  type TournamentScope,
  type TournamentTrack,
} from '@xianxia/shared';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { syncClient } from '../../services/syncClient';
import { useGameStore, type ActionFeedback } from '../../stores/gameStore';
import { SealBadge, SealButton, ScrollModal } from '../game';
import { PrizePreview, PrizeReceipt } from './TournamentPrizes';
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
const TABS: readonly { id: Tab|'disciples'; label: string }[] = [
  { id: 'sect', label: '内部大比' },
  { id: 'chuanguo', label: '川国大比' },
  { id: 'disciples', label: '道徒出战' },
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

/** 执法堂今日是否还有可报的大比（建筑红点用）。 */
export function hasTournamentToday(player: PlayerState): boolean {
  return (['sect','chuanguo'] as const).some(scope => {
    if(discipleCandidates(player,'qi',scope).length||discipleCandidates(player,'foundation',scope).length)return true;
    const track = tournamentTrackFor(player, scope);
    return !!track && getTournamentEntryPlan(player, scope, track).ok;
  });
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
      <p className="td-mine">你：第 {record.playerRank} 名</p>
      {record.prize && <PrizeReceipt prize={record.prize} />}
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
    (player.realm.realmId === 'jindan' || hasChuanguoQualification(player.sect.tournaments?.sect, player.sect.tournaments?.sect?.track ?? 'qi', player.sect.dayIndex)) &&
      player.sect.tournaments?.chuanguo?.dayKey !== player.sect.dayIndex ? 'chuanguo' : 'sect');
  const [disciplesOpen,openDisciples]=useState(false);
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
    try {
      const { feedback, confirmed } = await confirmProgressionAction(() => act({ type: 'tournament', scope, track }));
      if (!confirmed) {
        const reason = syncClient.getSnapshot().message;
        const message = reason === 'inventory_full' ? '纳戒已满，整理后可重新报名。'
          : reason === 'resource_overflow' ? '灵石已达上限，本次未报名。'
          : BLOCK_TEXT[reason] ?? feedback.message;
        return notify({ ok: false, message });
      }
      setWatching(scope);
    } finally { setBusy(false); }
  };

  const scopePanel = (scope: TournamentScope) => {
    const record = records[scope];
    const todayRecord = record?.dayKey === today ? record : undefined;
    const track = todayRecord?.track ?? tournamentTrackFor(player, scope);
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
              ? '同境切磋，同门留力。前八名可于当日报名川国大比。'
              : '六派同境界弟子同台。练气、筑基需当日内部大比前八，金丹直接报名。'}
          </p>
          <p className="td-rule">对手每场随机带灵兽、傀儡或两者。{track!=='qi'&&<>出战傀儡保留 {TOURNAMENT_PUPPET_BP/100}% 气血与攻击。</>}</p>
          {track && <PrizePreview scope={scope} track={track} realm={todayRecord?.prize?.pillRealm ?? player.realm.realmId} rank={todayRecord?.prize ? todayRecord.playerRank : undefined} />}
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
            todayRecord.combatVersion === TOURNAMENT_COMBAT_VERSION
              ? <SealButton onClick={() => setWatching(scope)}>{finished ? '重看本场' : '继续观看'}</SealButton>
              : <p className="td-rule">本场已结算，旧版对局仅保留名次和奖励。</p>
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
              {record.prize && <PrizeReceipt prize={record.prize} />}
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
          <GameButton skin="custom" key={entry.id} type="button" aria-pressed={tab === entry.id} onClick={() => entry.id==='disciples'?openDisciples(true):setTab(entry.id)}>
            {entry.label}
          </GameButton>
        ))}
      </nav>
      {disciplesOpen&&<ScrollModal scene open closePosition="top-right" title="道徒出战" className="dt-dialog" onClose={()=>openDisciples(false)}><SectDiscipleDesk p={player}/></ScrollModal>}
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

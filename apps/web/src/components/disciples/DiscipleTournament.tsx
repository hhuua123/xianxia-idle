import { useState } from 'react';
import {
  DISCIPLE_QUALIFICATION,
  DISCIPLE_RULES as R,
  canEnterDiscipleTournament,
  discipleCandidates,
  discipleStats,
  getItemConfig,
  playerAvatarPath,
  type PlayerState,
  type DiscipleTeam,
} from '@xianxia/shared';
import { SealButton } from '../game';
import { GameSelect } from '../game/GameFields';
import { useDiscipleAction, type Desk } from './useDiscipleAction';
import './disciples.css';

export function SectDiscipleDesk({ p }: { p: PlayerState }) {
  const desk = useDiscipleAction(p);
  return (
    <section className="dt-shell dt-sect">
      <DiscipleTournament {...desk} />
      <div className="dt-note" role="status">
        {desk.busy ? '静候赛果…' : desk.note || '道徒所得归师门，不占本人参赛次数'}
      </div>
    </section>
  );
}
export function DiscipleTournament(desk: Desk) {
  const { p, busy, tell } = desk;
  const [track, group] = useState<DiscipleTeam['track']>('qi'),
    [scope, match] = useState<DiscipleTeam['scope']>('sect');
  const result = p.disciples?.teams.find((t) => t.track === track && t.scope === scope);
  return (
    <div className="dt-duel">
      <div className="dt-row">
        <nav className="dt-nav">
          {(['qi', 'foundation'] as const).map((t) => (
            <button
              key={t}
              disabled={busy}
              aria-pressed={track === t}
              onClick={() => {
                group(t);
                tell('');
              }}
            >
              {t === 'qi' ? '炼气' : '筑基'}组
            </button>
          ))}
        </nav>
        <nav className="dt-nav">
          {(['sect', 'chuanguo'] as const).map((s) => (
            <button
              key={s}
              disabled={busy}
              aria-pressed={scope === s}
              onClick={() => {
                match(s);
                tell('');
              }}
            >
              {s === 'sect' ? '门内' : '川国'}
            </button>
          ))}
        </nav>
      </div>
      {!canEnterDiscipleTournament(p) ? (
        <p>拜入宗门，结丹后方可遣徒出战。</p>
      ) : result ? (
        <section className="dt-results">
          <h3>
            {track === 'qi' ? '炼气' : '筑基'} · {scope === 'sect' ? '门内' : '川国'}战绩
          </h3>
          {result.results.map((r) => (
            <div key={r.id}>
              <b>
                {r.name} · 第 {r.rank} 名
              </b>
              <span>
                灵石 +{r.stones}　声望 +{r.renown}
              </span>
              <small>
                {r.items.map((i) => getItemConfig(i.itemId)!.name + ' ×' + i.quantity).join('　')}
                {scope === 'sect' && r.rank <= DISCIPLE_QUALIFICATION ? '　晋级川国' : ''}
              </small>
            </div>
          ))}
          <p>今日已结算 · 奖励已收入纳戒</p>
        </section>
      ) : (
        <Lineup key={track + scope} {...desk} track={track} scope={scope} />
      )}
    </div>
  );
}
function Lineup({ p, scope, track, busy, send }: Desk & Pick<DiscipleTeam, 'scope' | 'track'>) {
  const pool = discipleCandidates(p, track, scope).sort(
    (a, b) => discipleStats(b, track).power - discipleStats(a, track).power,
  );
  const [ids, set] = useState(() => pool.slice(0, R.teamSize).map((u) => u.id));
  function arrange(i: number, value: string) {
    const next = [...ids],
      n = Number(value),
      other = ids.indexOf(n);
    if (n && other >= 0) next[other] = ids[i] ?? 0;
    next[i] = n;
    set(next);
  }
  const selected = ids.filter((id) => pool.some((u) => u.id === id));
  return (
    <>
      <h3>{scope === 'sect' ? '奉令出战' : '逐鹿川国'}</h3>
      <div className="dt-seats">
        {Array.from({ length: R.teamSize }, (_, i) => {
          const u = pool.find((v) => v.id === ids[i]);
          return (
            <div key={i}>
              {u ? <img alt="" src={playerAvatarPath(u.avatar)} /> : <span>虚席</span>}
              <small>{u ? '战力 ' + discipleStats(u, track).power.toLocaleString() : '—'}</small>
              <GameSelect
                aria-label={'出战席位' + (i + 1)}
                disabled={busy}
                value={u?.id ?? 0}
                options={[
                  { value: 0, label: '空缺' },
                  ...pool.map((v) => ({
                    value: v.id,
                    label: v.title || v.name,
                    icon: playerAvatarPath(v.avatar),
                  })),
                ]}
                onChange={(v) => arrange(i, v)}
              />
            </div>
          );
        })}
      </div>
      <div className="dt-paper">
        <p>{scope === 'sect' ? '每日每组一次 · 前八晋级川国' : '仅限今日门内前八 · 沿用门内战力'}</p>
        <small>
          {pool.length === 0
            ? scope === 'sect'
              ? '尚无符合境界的未参赛道徒'
              : '尚无本宗晋级道徒'
            : scope === 'sect'
              ? '高境压境参赛，每人限一组，空席不补'
              : '直接结算名次，奖励归师尊'}
        </small>
        <SealButton
          variant="gold"
          disabled={busy || !selected.length}
          onClick={() => void send({ type: 'compete', scope, track, ids: selected })}
        >
          {busy ? '论剑中…' : '出战 ' + selected.length + ' / ' + R.teamSize}
        </SealButton>
      </div>
    </>
  );
}

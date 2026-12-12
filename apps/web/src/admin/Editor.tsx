import { useState, type FormEvent } from 'react';
import { Plus, Trash2, ShieldCheck, ArrowRight, Check, AlertTriangle } from 'lucide-react';
import {
  ITEMS,
  giftName,
  giftLimit,
  giftText,
  type ReviewPlan,
  type OpsReport,
  RESOURCE_IDS,
  validGifts,
  type Gift,
} from '@xianxia/shared';
import { api, Drawer, errorText, num, type Edit } from './base';
import { Facts } from './Players';

const titles = {
  mail: '新建邮件',
  release: '新建推送',
  notice: '发布公告',
  pause: '暂停推送',
  resume: '恢复推送',
  expand: '扩大推送',
  revoke: '撤回',
  deleteAccount: '永久删除账号',
  freeze: '冻结账号',
  unfreeze: '解冻账号',
};
const act = {
  mail: '发送',
  release: '推送',
  notice: '发布',
  pause: '暂停',
  resume: '恢复',
  expand: '扩批',
  revoke: '撤回',
  deleteAccount: '永久删除',
  freeze: '冻结',
  unfreeze: '解冻',
};
const giftsAvailable = [...RESOURCE_IDS, ...ITEMS.filter((i) => giftLimit(i.id)).map((i) => i.id)];
export function Editor({
  draft: d,
  report,
  close,
  done,
}: {
  draft: Edit;
  report: OpsReport;
  close: () => void;
  done: (text: string) => void;
}) {
  const numbers = 'numbers' in d ? d.numbers : undefined;
  const creating = ['release', 'mail', 'notice'].includes(d.action);
  const release = d.action === 'release';
  const min = d.action === 'expand' ? d.row.percent + 1 : 1;
  const [mode, scope] = useState(numbers?.length ? 'list' : d.action === 'notice' ? 'all' : 'list');
  const [list, setList] = useState(numbers?.join('、') || '');
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [title, setTitle] = useState(''),
    [body, setBody] = useState(''),
    [reason, setReason] = useState('');
  const [days, setDays] = useState('7');
  const [version, setVersion] = useState(('version' in d && d.version) || report.packages.at(-1)?.version || '');
  const [percent, setPercent] = useState(
    String(d.action === 'expand' ? [10, 25, 50, 100].find((p) => p >= min) : numbers?.length ? 100 : 10),
  );
  const [gifts, setGifts] = useState<Gift[]>('gift' in d && d.gift ? [d.gift] : []);
  const [check, setCheck] = useState('');
  const [review, setReview] = useState<ReviewPlan>();
  const [busy, sending] = useState(false),
    [error, fail] = useState('');
  const deleting = d.action === 'deleteAccount';
  const risk = deleting || d.action === 'revoke' || d.action === 'freeze';
  const label = titles[d.action];
  function command() {
    const basic = { action: d.action, reason };
    if ('row' in d)
      return {
        ...basic,
        id: d.row.id,
        revision: d.row.revision,
        ...(d.action === 'expand' ? { percent: Number(percent) } : {}),
      };
    if (deleting) return { ...basic, playerNo: d.player.playerNo, username: d.player.username };
    if ('player' in d) return { ...basic, playerNo: d.player.playerNo };
    const audience =
      mode === 'all'
        ? { type: mode }
        : mode === 'list'
          ? {
              type: mode,
              numbers: list
                .trim()
                .split(/[\s,，、]+/)
                .map((n) => Number(n.replace(/^#/, ''))),
            }
          : { type: mode, from: Number(from), to: Number(to) };
    const data = { ...basic, audience, title, body };
    if (release) return { ...data, percent: Number(percent), version };
    return { ...data, days: Number(days), ...(d.action === 'mail' ? { gifts } : {}) };
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    fail('');
    sending(true);
    try {
      if (review) {
        if (review.confirmCount && check !== String(review.count)) throw Error('确认人数不一致');
        if (deleting && check !== d.player.username) throw Error('账号名不一致');
        await api('commit', { token: review.token, count: review.count, ...(deleting && { confirmUsername: check }) });
        done('已' + act[d.action] + ' · ' + review.scope);
      } else {
        if (!validGifts(gifts)) throw Error('附件不能重复，数量需在允许范围内');
        setReview(await api<ReviewPlan>('preview', command()));
        setCheck('');
      }
    } catch (e) {
      fail(errorText(e));
    } finally {
      sending(false);
    }
  }
  function updateGift(i: number, patch: Partial<Gift>) {
    setGifts(gifts.map((g, index) => (index === i ? { ...g, ...patch } : g)));
  }
  return (
    <Drawer title={review ? '确认' + act[d.action] : label} close={close} locked={busy}>
      <form className="editor" onSubmit={submit}>
        {review ? (
          <div className="drawer-body" key="confirm">
            <div className="review-title">
              <ShieldCheck />
              <span>
                请核对本次操作<small>预览名单已锁定，有效期 2 分钟</small>
              </span>
            </div>
            <h2>{review.summary}</h2>
            {body && <p className="message">{body}</p>}
            <Facts
              data={{
                目标范围: review.scope,
                本次人数: num(review.count) + ' 人',
                ...(creating && !release ? { 有效期: days + ' 天' } : {}),
                操作原因: review.reason,
              }}
            />
            {!!review.sample.length && <p className="hint">部分名单　{review.sample.join('、')}</p>}
            {gifts.length > 0 && <p>每人　{giftText(gifts)}</p>}
            <p className="message">
              <b>{gifts.length ? '发放总量' : '操作结果'}</b>
              <br />
              {review.total}
            </p>
            {!!gifts.length && <small>领取后才计入角色存档。已领取的附件无法撤回。</small>}
            {deleting && (
              <label>
                输入完整账号名 {d.player.username} 确认删除
                <input required autoComplete="off" autoCapitalize="none" spellCheck={false}
                  value={check} onChange={(e) => setCheck(e.target.value)} />
              </label>
            )}
            {review.confirmCount && (
              <label>
                请输入本次人数 {review.count} 确认
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={check}
                  onChange={(e) => setCheck(e.target.value)}
                  autoComplete="off"
                />
              </label>
            )}
          </div>
        ) : (
          <div className="drawer-body" key="draft">
            {creating && (
              <>
                {release && (
                  <label>
                    签名版本
                    <select required value={version} onChange={(e) => setVersion(e.target.value)}>
                      {!report.packages.length && <option value="">暂无可用版本</option>}
                      {report.packages.map((p) => (
                        <option key={p.version} value={p.version}>
                          v{p.version} · {p.channel} · 适用底包 ≥ {p.minShell}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  {release ? '推送名称' : '标题'}
                  <input
                    required
                    minLength={2}
                    maxLength={48}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={release ? '例如 青岚问道 · 第二批' : '填写标题'}
                  />
                </label>
                <label>
                  {release ? '版本说明' : '正文'}
                  <textarea
                    rows={4}
                    required
                    minLength={2}
                    maxLength={1000}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={release ? '说明本次更新包含的改动' : '写给玩家的内容'}
                  />
                </label>
                <fieldset>
                  <legend>{release ? '推送范围' : '接收范围'}</legend>
                  <div className="segmented">
                    {[
                      ['list', '指定玩家'],
                      ['range', '编号区间'],
                      ['all', '全服角色'],
                    ].map(([value, name]) => (
                      <button
                        type="button"
                        className={mode === value ? 'on' : ''}
                        key={value}
                        onClick={() => {
                          scope(value);
                          if (release) setPercent(value === 'list' ? '100' : '10');
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  {mode === 'list' ? (
                    <input
                      aria-label="玩家编号"
                      placeholder="输入编号，多人用逗号分隔，例如 10001,10003"
                      value={list}
                      required
                      onChange={(e) => setList(e.target.value)}
                    />
                  ) : mode === 'range' ? (
                    <div className="pair">
                      <input
                        aria-label="起始编号"
                        type="number"
                        min="10001"
                        placeholder="起始编号"
                        required
                        value={from}
                        onChange={(e) => setFrom(e.target.value)}
                      />
                      至
                      <input
                        aria-label="结束编号"
                        type="number"
                        min={Number(from) || 10001}
                        placeholder="结束编号"
                        required
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                      />
                    </div>
                  ) : (
                    <div className="warning">
                      <AlertTriangle /> 会覆盖当前全部正常角色，确认时需输入人数。
                    </div>
                  )}
                  <small>
                    按预览时的名单投递，排除冻结账号和未创角账号。{report.local && '试玩编号为 10001。'}
                  </small>
                </fieldset>
                {!release && (
                  <label>
                    有效期（天）
                    <input
                      value={days}
                      type="number"
                      required
                      min={1}
                      max={90}
                      onChange={(e) => setDays(e.target.value)}
                    />
                  </label>
                )}
                {d.action === 'mail' && (
                  <fieldset>
                    <legend>
                      邮件附件 <small>每人最多 8 种</small>
                    </legend>
                    {gifts.map((g, i) => (
                      <div className="pair gift-row" key={i}>
                        <select
                          aria-label={'附件 ' + (i + 1)}
                          value={g.id}
                          onChange={(e) => updateGift(i, { id: e.target.value, quantity: 1 })}
                        >
                          {giftsAvailable
                            .filter((id) => id === g.id || !gifts.some((x) => x.id === id))
                            .map((id) => (
                              <option key={id} value={id}>
                                {giftName(id)}
                              </option>
                            ))}
                        </select>
                        <input
                          aria-label={'数量 ' + (i + 1)}
                          type="number"
                          min={1}
                          max={giftLimit(g.id)}
                          value={g.quantity || ''}
                          required
                          onChange={(e) => updateGift(i, { quantity: Number(e.target.value) })}
                        />
                        <button
                          type="button"
                          className="icon"
                          aria-label="移除附件"
                          onClick={() => setGifts(gifts.filter((_, j) => i !== j))}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                    {gifts.length < 8 && (
                      <button
                        type="button"
                        className="add"
                        onClick={() =>
                          setGifts([
                            ...gifts,
                            { id: giftsAvailable.find((id) => !gifts.some((x) => x.id === id))!, quantity: 1 },
                          ])
                        }
                      >
                        <Plus />
                        添加附件
                      </button>
                    )}
                  </fieldset>
                )}
              </>
            )}
            {'player' in d && (
              <p className="message">
                {label} · {d.player.displayName || d.player.username} #{d.player.playerNo}
                {deleting && <><br />账号 {d.player.username} · {d.player.realm}<br />请先退出游戏。删除后无法恢复角色和邮件。</>}
              </p>
            )}
            {'row' in d && (
              <p className="message">
                {d.row.title} ·{' '}
                {d.row.version ? 'v' + d.row.version + ' · 当前 ' + d.row.percent + '%' : d.row.total + ' 人'}
              </p>
            )}
            {(release || d.action === 'expand') && (
              <fieldset>
                <legend>{release ? '首批比例' : '扩至目标比例'}（%）</legend>
                <div className="pair percent">
                  {[10, 25, 50, 100]
                    .filter((n) => n >= min)
                    .map((n) => (
                      <button
                        type="button"
                        key={n}
                        className={String(n) === percent ? 'on' : ''}
                        onClick={() => setPercent(String(n))}
                      >
                        {n}%
                      </button>
                    ))}
                  <input
                    aria-label="自定义比例"
                    type="number"
                    required
                    min={min}
                    max={100}
                    value={percent}
                    onChange={(e) => setPercent(e.target.value)}
                  />
                </div>
                <small>按固定次序选人，人数向上取整。扩批会保留已入选玩家。</small>
              </fieldset>
            )}
            <label>
              操作原因 <small>仅写入后台记录</small>
              <input
                required
                minLength={2}
                maxLength={160}
                placeholder="说明本次操作的用途"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <footer>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (review) {
                setReview(undefined);
                fail('');
              } else close();
            }}
          >
            {review ? '返回修改' : '取消'}
          </button>
          <button
            type="submit"
            className={'primary' + (risk ? ' risk' : '')}
            disabled={busy || (!!review && deleting && check !== d.player.username) || !!(review?.confirmCount && check !== String(review.count))}
          >
            {busy ? (
              '处理中…'
            ) : review ? (
              <>
                确认{act[d.action]} <Check />
              </>
            ) : (
              <>
                预览并核对 <ArrowRight />
              </>
            )}
          </button>
        </footer>
      </form>
    </Drawer>
  );
}

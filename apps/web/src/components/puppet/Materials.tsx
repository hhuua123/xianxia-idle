import { confirmProgressionAction } from '../../services/confirmedProgression';
import { useState } from 'react';
import {
  getEstate,
  getPuppet,
  purificationPlan,
  puppetRules as rules,
  refinedItem,
  type PlayerState,
  type PuppetAction,
} from '@xianxia/shared';
import { GameButton as Button, ScrollModal } from '../game';
import { GameInput } from '../game/GameInput';
import { ConfirmDialog } from '../game/ConfirmButton';
import { syncClient } from '../../services/syncClient';
import { useGameStore } from '../../stores/gameStore';
import './puppet.css';

export function usePuppetAction(p: PlayerState) {
  const [busy, setBusy] = useState(false),
    [note, tell] = useState('');
  async function send(action: PuppetAction, message: string) {
    if (busy) return;
    const generation = syncClient.getSnapshot().generation,
      revision = getEstate(p).revision;
    setBusy(true);
    tell('');
    try {
      const {confirmed, feedback} = await confirmProgressionAction(() =>
        useGameStore.getState().growthAction({
          type: 'estate', revision, intent: { type: 'puppet', action },
        }),
      );
      if (generation !== syncClient.getSnapshot().generation) return;
      tell(confirmed ? message : feedback.message);
      return confirmed;
    } catch {
      tell('同步未确认，请核对结果后再试。');
    } finally {
      setBusy(false);
    }
  }
  return { busy, note: busy ? '正在确认…' : note, send, clear: () => tell('') };
}

export function Purification() {
  const p = useGameStore((s) => s.player);
  const [resource, choose] = useState(0),
    [tier, select] = useState(0),
    [amount, setAmount] = useState('1'),
    [batch, confirm] = useState(0);
  const { busy, note, send, clear } = usePuppetAction(p);
  const plan = purificationPlan(p, resource, tier),
    quantity = Number(amount);
  const valid = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= plan.maximum;
  function refine(n: number) {
    confirm(0);
    void send({ op: 'refine', resource, tier, quantity: n }, '已提纯 ' + plan.name + ' × ' + n);
    setAmount('1');
  }
  return (
    <fieldset disabled={busy} className="purify">
      <div className="pu-row">
        {rules.resources.map((r, i) => (
          <Button
            key={r.id}
            skin="custom"
            aria-pressed={resource === i}
            onClick={() => {
              choose(i);
              select(0);
              setAmount('1');
              clear();
            }}
          >
            {r.name}
          </Button>
        ))}
      </div>
      <div className="pu-row pu-tiers">
        {rules.ages.map((age, t) => {
          const item = refinedItem(resource, t);
          return (
            <Button
              key={age}
              skin="custom"
              aria-pressed={tier === t}
              aria-label={item.name}
              onClick={() => {
                select(t);
                setAmount('1');
                clear();
              }}
            >
              <img src={item.icon} alt="" />
              {age}
            </Button>
          );
        })}
      </div>
      <div>
        <strong>
          {plan.cost} {plan.source}　→　1 {plan.name}
        </strong>
        <p>
          {plan.source} {plan.amount}　·　{plan.name} {plan.owned}
        </p>
      </div>
      <div className="pu-row pu-quantity">
        <GameInput
          aria-label="提纯数量"
          type="number"
          min={1}
          max={plan.maximum}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            clear();
          }}
        />
        <Button
          disabled={!plan.maximum}
          onClick={() => {
            setAmount(String(plan.maximum));
            clear();
          }}
        >
          最大
        </Button>
        <Button
          skin="primary"
          disabled={!valid}
          onClick={() => (quantity === 1 ? refine(1) : confirm(quantity))}
        >
          提纯
        </Button>
      </div>
      <small role="status">
        {note ||
          (!plan.maximum
            ? '还差 ' + (plan.cost - plan.amount) + ' ' + plan.source
            : valid
              ? '消耗 ' + plan.cost * quantity + ' ' + plan.source + ' · 最多 ' + plan.maximum + ' 份'
              : '请输入 1 至 ' + plan.maximum + ' 的整数')}
      </small>
      {batch > 0 && (
        <ConfirmDialog
          title="整批提纯"
          label="确认提纯"
          risk="change"
          resetKey={resource + '-' + tier + '-' + batch}
          disabled={busy || plan.maximum < batch}
          onCancel={() => confirm(0)}
          onConfirm={() => refine(batch)}
        >
          消耗 {plan.source} × {plan.cost * batch}，获得 {plan.name} × {batch}。提纯后无法还原。
        </ConfirmDialog>
      )}
    </fieldset>
  );
}

export function Vault({ p }: { p: PlayerState }) {
  const [open, show] = useState(false);
  const { stock } = getPuppet(p);
  const [choice, set] = useState<[number, number] | null>(null);
  const i =
    choice?.[0] ??
    Math.max(
      0,
      stock.findIndex((row) => row.some(Boolean)),
    );
  const t = choice?.[1] ?? Math.max(0, stock[i].findIndex(Boolean));
  const item = refinedItem(i, t);
  return (
    <>
      <Button className="pu-vault-link" skin="link" onClick={() => show(true)}>
        灵材藏阁
      </Button>
      {open && (
        <ScrollModal
          scene
          open
          title="灵材藏阁"
          className="pu-vault"
          closePosition="top-right"
          onClose={() => show(false)}
        >
          <section className="pu-vault-detail">
            <img src={item.icon} alt="" />
            <div>
              <strong>
                {item.name} × {stock[i][t]}
              </strong>
              <p><small>{item.no}</small> · {item.description}</p>
            </div>
          </section>
          <div className="pu-vault-grid">
            <span />
            {rules.resources.map((r) => (
              <b key={r.id}>{r.product}</b>
            ))}
            {rules.ages.map((age, y) => (
              <div key={age}>
                <b>{age}</b>
                {rules.resources.map((r, x) => {
                  const m = refinedItem(x, y);
                  return (
                    <Button
                      skin="custom"
                      key={r.id}
                      aria-pressed={i === x && t === y}
                      aria-label={m.name + ' × ' + stock[x][y]}
                      onClick={() => set([x, y])}
                    >
                      <img src={m.icon} alt="" />
                      <span>{stock[x][y]}</span>
                    </Button>
                  );
                })}
              </div>
            ))}
          </div>
          <p>灵材单独收存，不占纳戒格位，不可摧毁。</p>
        </ScrollModal>
      )}
    </>
  );
}

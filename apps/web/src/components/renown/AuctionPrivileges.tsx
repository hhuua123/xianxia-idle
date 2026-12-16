import { useState } from 'react';
import {
  AUCTION_PRIVILEGES,
  requestKind,
  auctionCatalogue,
  auctionName,
  auctionBenefits,
  RENOWN_RANKS,
  renownRank,
  type PlayerState,
  type AuctionIntent,
  type AuctionBook,
} from '@xianxia/shared';
import { GameButton, GameSelect, SealButton } from '../game';
import './renown.css';

type Request = NonNullable<AuctionBook['request']>;
export function AuctionPrivileges({
  p,
  book,
  send,
}: {
  p: PlayerState;
  book: AuctionBook;
  send: (a: AuctionIntent) => void;
}) {
  const rights = auctionBenefits(p),
    options = auctionCatalogue(p);
  const kinds = requestKind.options.filter((k) => options.some((l) => l.kind === k));
  const wanted = book.request;
  const [kind, setKind] = useState(wanted?.kind ?? kinds[0]),
    [id, setId] = useState(wanted?.id ?? '');
  const matching = options.filter((l) => l.kind === kind);
  const target = options.find((l) => l.kind === wanted?.kind && l.id === wanted?.id);
  function register(request?: Request) {
    send({
      type: 'auction',
      op: 'wish',
      day: book.day,
      index: 0,
      price: 0,
      ...(request ? { request } : {}),
    });
  }
  return (
    <section className="rn-vip" aria-label="商盟礼遇">
      <div className="rn-banner rn-auction">
        <div>
          <small>天 川 商 盟　·　{RENOWN_RANKS[renownRank(p.reputation)].title}</small>
          <h3>{rights.rare ? '珍品邀约' : rights.vip ? '贵宾席' : '明日预告'}</h3>
          <p>
            {book.preview
              ? '明日上拍　' + auctionName(book.preview, p) + ' ×' + book.preview.qty
              : `声望达到 ${AUCTION_PRIVILEGES[0].at} 可提前查看明日拍品`}
          </p>
          {wanted && (
            <p>优先寻访　{target ? auctionName(target, p) : wanted.id ? '暂时无货' : wanted.kind}</p>
          )}
        </div>
      </div>
      <details>
        <summary>
          {rights.category ? '求购登记' : '贵宾待遇'}
          {wanted
            ? ' · ' + (target ? auctionName(target, p) : wanted.id ? '原委托已不可购' : wanted.kind)
            : ''}
        </summary>
        {rights.category && (
          <>
            <div className="rn-request">
              <label>
                求购品类
                <GameSelect aria-label="求购品类" value={kind}
                  onChange={v => {setKind(v as Request['kind']); setId('');}}
                  options={kinds.map(k => ({value: k, label: k}))} />
              </label>
              {rights.exact && (
                <label>
                  指定拍品
                  <GameSelect aria-label="指定拍品" value={id} onChange={setId}
                    options={[{value:'',label:'此类均可'}, ...matching.map(l => ({value:l.id, label:auctionName(l,p)}))]} />
                </label>
              )}
              <SealButton
                disabled={!kind || !matching.length || (!!id && !matching.some((l) => l.id === id))}
                onClick={() => register({ kind, ...(id ? { id } : {}) })}
              >
                登记求购
              </SealButton>
              {wanted && (
                <GameButton
                  skin="link"
                  onClick={() => {
                    register();
                    setId('');
                  }}
                >
                  取消求购
                </GameButton>
              )}
            </div>
            <p>下一场起优先安排可购拍品，登记持续有效。免委托费，成交照常付灵石。</p>
          </>
        )}
        <div className="rn-privileges">
          {AUCTION_PRIVILEGES.map(({ at, id, label }) => (
            <div key={id} data-open={rights[id]}>
              <span>{label}</span>
              <b>{rights[id] ? '已享' : '声望 ' + at}</b>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

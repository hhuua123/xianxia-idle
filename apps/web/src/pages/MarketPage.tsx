import { SpiritPool } from '../components/spirit-pool/SpiritPool';
import { injuryMs, spiritPoolState, fateItem, streetTokenOffer } from '@xianxia/shared';
import { PavilionPets } from '../components/pet/PavilionPets';
import {MifaShop} from '../components/gongfa/Mifa';
import { PurchaseControl } from '../components/game/PurchaseControl';
import { GameButton } from '../components/game/GameButton';
import { PhonePanel } from '../components/phone/PhonePanel';
import { ScrollArea, usePhone } from '../components/phone/PhonePages';
import {SectRelations} from './SectRelations';
import {EstateEntry} from '../components/cave/Estate';
import { SumeruGame } from '../components/sumeru/SumeruGame';
import { useActionNotice } from '../components/game/ActionNotice';
import { GongfaArtwork } from '../components/gongfa/GongfaArtwork';
import { AttributeBonuses } from '../components/game/EquipmentAttributes';
import { ItemName, ItemGrade, ItemGradeFrame } from '../components/game/RealmGrade';
import { useEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import {
  COMMERCE_CONFIG, FATE_GOODS, fateOffer, nextFragment,
  canEnterCommerceLocation,
  getRealmConfig,
  getCommerceGolem,
  getCommerceOffer,
  getGearConfig,
  getItemConfig,
  getGongfaByBook,
  resourceUnits,
  unitsToMicros,
  SKILL_CONFIG,
  type CommerceBattleDetail,
  type CommerceGood,
  type CommerceNpc,
  type PlayerState,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type CommerceCommand } from '../stores/gameStore';
import { useBattleScene } from '../services/receiptClaims';
import { syncClient } from '../services/syncClient';
import {
  BattleReportModal,
  GameBackButton,
  GameNumber,
  ScrollModal,
  SealBadge,
  SealButton,
} from '../components/game';
import './commerce.css';


const { bribeSpiritStones } = COMMERCE_CONFIG;
const locations = COMMERCE_CONFIG.locations;
const floors = COMMERCE_CONFIG.floors;
const gate = locations.find((entry) => entry.id === 'gate')!;
const gateGuard = floors[0].guard;
const floorNames = ['一层', '二层', '三层', '四层'];
type Run = (command: CommerceCommand) => Promise<boolean>;

export function MarketPage({ backRef }: { backRef: Ref<HTMLButtonElement> }) {
  const phone = usePhone();
  const player = useGameStore((state) => state.player);
  const openLobby = useGameStore((state) => state.setActiveTab);
  const act = useGameStore((state) => state.commerceAction);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [mode, setMode] = useState<'outer' | 'pavilion'>('outer');
  const [locationId, setLocationId] = useState(gate.id);
  const [selectedFloor, setSelectedFloor] = useState(1);
  const [notice, setNotice] = useActionNotice('');
  const [bribeOpen, setBribeOpen] = useState(false);
  const [sumeruOpen, setSumeruOpen] = useState(false);
  const [battle, setBattle] = useState<CommerceBattleDetail>();
  useBattleScene(`${mode}:${locationId}:${selectedFloor}:${sumeruOpen}`);
  const { unlockedFloor, defeatedGolems, bribedGate } = player.commerce;
  const unavailable = sync.online && syncClient.hasBlockingWrite();
  const outer = mode === 'outer' || unlockedFloor === 0;
  const selectedLocation = locations.find((entry) => entry.id === locationId) ?? gate;
  const location = canEnterCommerceLocation(player.realm.realmId, selectedLocation) ? selectedLocation : gate;
  const floor = floors[Math.min(selectedFloor, Math.max(1, unlockedFloor)) - 1];
  const tokens = streetTokenOffer(player);
  const atGate = location.id === gate.id;
  const lastFloor = useRef(unlockedFloor);
  useEffect(() => {
    if (mode === 'pavilion' && unlockedFloor > lastFloor.current)
      setSelectedFloor(unlockedFloor);
    lastFloor.current = unlockedFloor;
  }, [mode, unlockedFloor]);

  const selectMode = (target: 'outer' | 'pavilion') => {
    if (target === 'pavilion' && unlockedFloor === 0) {
      setLocationId(gate.id);
      setNotice('需击败木甲人，或私下打点守门人，方可进入万宝主阁。');
      return;
    }
    if (target === 'pavilion' && mode !== 'pavilion') setSelectedFloor(unlockedFloor);
    setMode(target);
    setNotice('');
  };
  const run: Run = async (command) => {
    const result = await settledLocalAction(act(command));
    if (result.detail?.report) setBattle(result.detail);
    else setNotice(result.message);
    return result.ok;
  };
  if (injuryMs(player)) return <main className="sp-ritual">
    <header>重伤未愈 · 坊市暂闭</header>
    <span>战斗属性降低 90%，暂时无法渡劫。</span>
    <span>还需静养 {Math.ceil(injuryMs(player)/1000)} 秒</span>
    <SealButton ref={backRef} onClick={()=>openLobby('cultivate')}>返回大厅</SealButton>
  </main>;
  const battleName = battle ? getCommerceGolem(battle.golemId)?.name : undefined;

  return (
    <>
      {sumeruOpen && <SumeruGame onClose={() => setSumeruOpen(false)} />}
      <header className="sect-manor-top commerce-top">
        <GameBackButton ref={backRef} label={outer ? "返回大厅" : "返回外苑"} onClick={() => outer ? openLobby('cultivate') : selectMode("outer")} />
        <h1>{phone ? '商盟' : '凡人修行路 · 商盟'}</h1>
        <div className="commerce-wallet">
          <SectRelations/>
          <EstateEntry start="专拍" label="拍卖会"/>
          <span>
            灵石 <GameNumber value={resourceUnits(player.resources.spiritStone)} />
          </span>
          <span>
            仙缘 <GameNumber value={player.immortalFate} />
          </span>
        </div>
      </header>
      <main className="commerce-workspace" data-mode={outer ? 'outer' : 'pavilion'}>
        <nav className="commerce-modes" aria-label="商盟区域">
          <SealButton
            variant={outer ? 'jade' : 'ink'}
            aria-pressed={outer}
            onClick={() => selectMode('outer')}
          >
            商盟外苑
          </SealButton>
          <SealButton
            variant={outer ? 'ink' : 'jade'}
            aria-pressed={!outer}
            aria-description={unlockedFloor === 0 ? '未解锁' : undefined}
            onClick={() => selectMode('pavilion')}
          >
            {unlockedFloor === 0 && <LockIcon />} 万宝主阁
          </SealButton>
        </nav>
        <section className="commerce-banner" aria-label={outer ? '外苑全景' : '主阁全景'}>
          <h2>{outer ? `商盟外苑 · ${location.name}` : '万宝主阁'}</h2>
          <p>
            {outer
              ? '三界通商，万宝汇聚'
              : `已开 ${floorNames[unlockedFloor - 1]} · ${floors[unlockedFloor - 1].name}`}
          </p>
        </section>
        {outer && (
          <nav className="commerce-locations" aria-label="外苑地点">
            {locations.map((entry) => (
              <GameButton skin="custom"
                key={entry.id}
                type="button"
                aria-pressed={entry.id === location.id}
                disabled={entry.id === 'ferry' && !canEnterCommerceLocation(player.realm.realmId, entry)}
                onClick={() => {
                  if (entry.requiredRealm && !canEnterCommerceLocation(player.realm.realmId, entry)) {
                    setNotice(`${entry.name}需达到${getRealmConfig(entry.requiredRealm).name}期方可进入。`);
                    return;
                  }
                  setLocationId(entry.id);
                  setNotice('');
                }}
              >
                <img src={entry.icon} alt="" />
                <span>{entry.name}{entry.requiredRealm && <small>{getRealmConfig(entry.requiredRealm).name}开放</small>}</span>
              </GameButton>
            ))}
          </nav>
        )}
        {outer && location.id==='spirit_pool' ? <SpiritPool key={sync.generation+':'+spiritPoolState(player).day} intro={location.intro} player={player} blocked={unavailable}/> :
        <div className="commerce-core" key={outer ? locationId : floor.id}>
          <aside className="commerce-people" aria-label={outer ? '在场人物' : '主阁楼层'}>
            {outer ? (
              <>
                <h3>{location.name}</h3>
                <p>{location.intro}</p>
                <ul className="commerce-person-list">
                  <li>
                    <Portrait
                      src={location.npc.avatar}
                      name={location.npc.name}
                      label={location.npc.role}
                    />
                  </li>
                  {atGate && (
                    <li>
                      <Portrait
                        src={gateGuard.avatar}
                        name={gateGuard.name}
                        label={
                          bribedGate
                            ? '门仪已收'
                            : defeatedGolems.includes(gateGuard.id)
                              ? '已击败'
                              : gateGuard.benchmark
                        }
                      />
                    </li>
                  )}
                </ul>
              </>
            ) : (
              <>
                <h3>登阁阶梯</h3>
                <ScrollArea label="主阁楼层"><ol className="commerce-stairs">
                  {floors.map((entry) => {
                    const accessible = unlockedFloor >= entry.level;
                    const next = unlockedFloor + 1 === entry.level;
                    const status = defeatedGolems.includes(entry.guard.id)
                      ? '守阁已破'
                      : accessible && bribedGate && entry.level === 1
                        ? '门仪放行'
                        : next
                          ? `挑战${entry.guard.name}`
                          : '前层未通';
                    return (
                      <li key={entry.id}>
                        <GameButton skin="custom"
                          type="button"
                          aria-pressed={floor.level === entry.level}
                          disabled={!accessible && (!next || unavailable)}
                          onClick={() => {
                            if (accessible) {
                              setSelectedFloor(entry.level);
                              setNotice('');
                            } else run({ type: 'challenge', golemId: entry.guard.id });
                          }}
                        >
                          <img src={entry.guard.avatar} alt="" />
                          <span>
                            <strong>
                              {floorNames[entry.level - 1]} · {entry.name}
                            </strong>
                            <small>
                              {entry.guard.name} ·{' '}
                              {next || !accessible ? entry.guard.benchmark : status}
                            </small>
                            {!accessible && (
                              <small className={next ? 'commerce-next' : ''}>
                                {status}
                              </small>
                            )}
                          </span>
                        </GameButton>
                      </li>
                    );
                  })}
                </ol></ScrollArea>
              </>
            )}
          </aside>
          <section className="commerce-work" aria-label="商盟事务"><ScrollArea label="商盟事务" key={outer ? location.id : floor.id}>
            {outer ? (
              <Merchant person={location.npc} />
            ) : floor.npc ? (
              <Merchant person={floor.npc} />
            ) : (
              <header className="commerce-merchant">
                <img src={floor.guard.avatar} alt="" />
                <div>
                  <h3>{floor.guard.name}</h3>
                  <p>已击败守阁甲人。</p>
                </div>
              </header>
            )}

            {outer && atGate && (
              <div className="commerce-gate">
                {unlockedFloor === 0 ? (
                  <>
                    <SealButton
                      disabled={unavailable}
                      onClick={() => run({ type: 'challenge', golemId: gateGuard.id })}
                    >
                      挑战{gateGuard.name}
                    </SealButton>
                    <SealButton
                      variant="gold"
                      className="commerce-bribe"
                      onClick={() => setBribeOpen(true)}
                    >
                      私下打点 · 贿赂入阁
                    </SealButton>
                  </>
                ) : (
                  <SealButton onClick={() => selectMode('pavilion')}>
                    前往万宝主阁
                  </SealButton>
                )}
              </div>
            )}
            {outer && atGate && (
              <section className="daily-map-shop" aria-label="地图扫荡令">
                <img src={getItemConfig('map_token')!.icon} width="40" height="40" alt="" />
                <div>
                  <h3>地图扫荡令</h3>
                  <p>{tokens.price} 灵石 / 枚 · 今日余 {tokens.remaining}/{tokens.limit}</p>
                </div>
                <PurchaseControl source={{ type: 'street' }} itemId="map_token" price={tokens.price}
                  remaining={tokens.remaining} disabled={unavailable} />
              </section>
            )}
            {outer && location.id==='qixian' && <FateShelf player={player}/>}
            {outer && location.goods.length > 0 && (
              <Shelf
                title={location.shelf!}
                locationId={location.id}
                goods={location.goods}
                player={player}
              />
            )}
            {outer && location.id === 'ferry' ? <section className="commerce-preview"><h3>镇住渡口异兽</h3><p>携九位灵宠合力镇压，抓住破绽出剑。每日每只异兽可挑战一次，按伤害获得弟子招募卷。</p><SealButton onClick={() => setSumeruOpen(true)}>{player.sumeru?.session ? '继续镇压' : '镇压异兽'}</SealButton></section> : null}
            {outer && location.preview && location.id !== 'ferry' && (
              <section className="commerce-preview"><h3>{location.preview.title}</h3><p>{location.preview.description}</p></section>
            )}
            {!outer && !floor.preview &&
              (
                <>
                  {floor.level === 1 && <PavilionPets player={player} />}
                  <Shelf
                    title={floor.shelf!}
                    locationId={floor.id}
                    goods={floor.goods.filter((g) => !!getGearConfig(g.itemId))}
                    player={player}
                  />
                  <Shelf
                    title="丹药与灵材"
                    locationId={floor.id}
                    goods={floor.goods.filter((g) => !getGearConfig(g.itemId))}
                    player={player}
                  />
                </>
              )}
          </ScrollArea></section>
        </div>}
      </main>
      <ScrollModal
        open={bribeOpen && unlockedFloor === 0}
        title="私下打点 · 确认入阁"
        focusTitle
        onClose={() => setBribeOpen(false)}
      >
        <p className="sect-intro">
          交付 <GameNumber value={bribeSpiritStones} suffix=" 灵石" />
          ，守门人将放行至一层筑基阁。
        </p>
        <p className="sect-meta">
          当前持有{' '}
          <GameNumber value={resourceUnits(player.resources.spiritStone)} suffix=" 灵石" />
          。
        </p>
        <SealButton
          variant="gold"
          className="mt-3"
          disabled={
            unavailable || player.resources.spiritStone < unitsToMicros(bribeSpiritStones)
          }
          onClick={async () => {
            if (await run({ type: 'bribe' })) setBribeOpen(false);
          }}
        >
          确认交付门仪
        </SealButton>
      </ScrollModal>
      <BattleReportModal
        report={battle?.report ?? null}
        title={`${battleName ?? '商盟甲人'}战报`}
        scene={{ id: `commerce.${COMMERCE_CONFIG.floors.find((f) => f.guard.id === battle?.golemId)?.id ?? 'foundation'}`, kind: 'commerce' }}
        settlementNote={
          battle?.won ? `第 ${battle.unlockedFloor} 层已解锁。` : '备好功法装备，再来挑战。'
        }
        onClose={() => setBattle(undefined)}
      />
    </>
  );
}

function LockIcon() {
  return (
    <svg
      className="commerce-lock"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <rect x="3" y="7" width="10" height="7" rx="1" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" />
    </svg>
  );
}
function Portrait({ src, name, label }: { src?: string; name: string; label: string }) {
  return (
    <>
      {src && <img src={src} alt="" />}
      <div>
        <small>{label}</small>
        <strong>{name}</strong>
      </div>
    </>
  );
}
function Merchant({ person }: { person: CommerceNpc }) {
  return (
    <header className="commerce-merchant">
      {person.avatar && <img src={person.avatar} alt="" />}
      <div>
        <h3>
          {person.name} <SealBadge>{person.role}</SealBadge>
        </h3>
        <p>「{person.dialogue}」</p>
      </div>
    </header>
  );
}
function Shelf({
  title,
  locationId,
  goods,
  player,
}: {
  title: string;
  locationId: string;
  goods: readonly CommerceGood[];
  player: PlayerState;
}) {
  if (!goods.length) return null;
  return (
    <PhonePanel title={title} trigger={title+' · '+goods.length+' 件'} className="phone-market"><section className="commerce-shelf" aria-label={title}>
      <h3>{title}</h3>
      <ul>
        {goods.map((good) => {
          const item = getItemConfig(good.itemId)!;
          const gear = getGearConfig(good.itemId);
          const manual = getGongfaByBook(item.id);
          const offer = getCommerceOffer(player, locationId, item.id)!;
          return (
            <li key={item.id}>
              <div className="commerce-product">
                <ItemGradeFrame itemId={item.id}>
                  {manual ? <GongfaArtwork skillId={manual.id} size="thumb" width="128" height="128" loading="lazy" />
                    : <img src={item.icon} alt="" />}
                </ItemGradeFrame>
                <div>
                  <strong><ItemName itemId={item.id} /></strong> <ItemGrade itemId={item.id} />
                  {gear ? (
                    <p>装备本体（+0） · <AttributeBonuses bonuses={gear.statBonuses} /></p>
                  ) : (
                    <p>{offer.paused ? '悟道丹用途调整中，暂停售卖。' : item.description}</p>
                  )}
                </div>
              </div>
              <div className="commerce-price">
                {offer.price<offer.originalPrice&&<small className="rn-price">声望九八折 <s>{offer.originalPrice}</s></small>}
                <PurchaseControl inlinePrice source={{ type: 'commerce', locationId }} itemId={item.id} price={offer.price}
                  disabled={!offer.affordable} label={`购入${item.name}`} text={offer.paused ? '暂停售卖' : '购入'} />
              </div>
            </li>
          );
        })}
      </ul>
    </section></PhonePanel>
  );
}

function FateShelf({player}:{player:PlayerState}){
  const [category,change]=useState('物资');
  const groups=['物资','道具','强化','系统','秘法'];
  const goods=FATE_GOODS.filter(g=>(!g.pool||g===nextFragment(player)) && (g.resource?'物资':g.pool?'系统':g.item?.startsWith('secret_')?'强化':'道具')===category);
  return <PhonePanel title="祈仙阶" trigger="仙缘货架" className="phone-market">
    <section className="commerce-shelf fate-shelf" aria-label="仙缘货架">
      <nav aria-label="仙缘品类">{groups.map(label=><GameButton key={label} skin="tab" fit aria-pressed={label===category} onClick={()=>{change(label);}}>{label}</GameButton>)}</nav>
      {category==="秘法"?<MifaShop player={player}/>:<>
      <p>持有 {player.immortalFate.toLocaleString('zh-CN')} 仙缘 · {category==='物资'?'仓满余量存入洞府对应仓库暂存':category==='系统'?'系统碎片 · 永久限购一枚':'每日限购于零时重置'}</p>
      {!goods.length && <p>已集齐全部系统碎片</p>}
      <ul>{goods.map(g=>{
        const {available,description,remaining}=fateOffer(player,g.id)!;
        const item=g.item?getItemConfig(g.item):null;
        return <li key={g.id}>
          <div className="commerce-product">
            <img src={fateItem(g).icon} alt="" />
            <div>
              <strong>{g.name} <small>{fateItem(g).no}</small></strong>
              <p>{description||item?.description}</p>
              <small>{g.lifetime?'永久':'今日'}剩余 {remaining} / {g.limit}</small>
            </div>
          </div>
          <div className="commerce-price">
            <PurchaseControl inlinePrice source={{type:'commerce',locationId:'qixian'}} itemId={g.id} price={g.price}
              remaining={remaining} disabled={!available||!remaining} text={!remaining?'已购完':!available?'暂未开放':'购入'}/>
          </div>
        </li>;
      })}</ul>
    </>}</section>
  </PhonePanel>;
}

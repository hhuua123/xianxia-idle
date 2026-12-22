import { ScrollArea } from './phone/PhonePages';
import { AudioControls } from './account/AudioControls';
import { GameButton } from './game/GameButton';
import { Practice } from './travel/Puzzle';
import {AssetDownload} from './account/AssetDownload';
import {restoreImages, useImageDownload} from '../services/imageDownload';
import { UpdateControls } from './account/UpdateControls';
import { useActionNotice } from './game/ActionNotice';
import { setBattleMotion, useBattleMotion, type BattleMotionPref } from './battle/battlePrefs';
import { useGameStore } from '../stores/gameStore';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { formatPlayerTag, PLAYER_GENDER_LABEL } from '@xianxia/shared';
import { accountMemory, type RememberedAccount } from '../services/accountMemory';
import { signOut, switchTo } from '../services/accountSession';
import { AccountList, PlayerAvatar } from './account/AccountList';
import './account/account.css';
import { syncClient } from '../services/syncClient';
import { ScrollModal, SealButton, SealBadge, BattleReportModal, floatText } from './game';
import { explorationSettlement } from '../lib/battleSettlement';
import type { BattleSceneRef } from '../lib/battleScenes';
import { CULTIVATION_MICROS_PER_POINT, SECT_PROGRESSION, getItemConfig, COMMERCE_CONFIG, type ExploreDetail, type TrialDetail, getCommerceGolem, type MapReward, type BattleResult, type SyncResponse } from '@xianxia/shared';
import { currentBattleScene, isBackgroundReceipt, isReceiptClaimed, useBattleScene } from '../services/receiptClaims';

type EffectNotice={title:string;summary:string;note:string};
type SyncBattle = { settlementNote?: string; outcome?:EffectNotice; scene?: BattleSceneRef; report: BattleResult; title?: string; reward?: MapReward };
const OPEN_SETTINGS_EVENT = 'xianxia-open-settings';
/**
 * 全局只挂一份 AuthModal（系统栏里，不随大厅重挂而卸载）。
 * 别处的齿轮只发这个事件打开它，避免同步回执的飘字与战报被多份实例重复处理。
 */
export function openSettings() {
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}
/** 设置齿轮印章。大厅顶栏等处直接用它，点击打开全局唯一的系统设置。 */
export function SettingsButton({ onClick = openSettings }: { onClick?: () => void }) {
  return (
    <SealButton
      className="lobby-settings"
      aria-label="设置"
      variant="ink"
      onClick={onClick}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z" />
      </svg>
    </SealButton>
  );
}
/** 系统设置：账号卡片、切换账号、退出登录、同步状态与界面偏好。全局只挂一份。 */
export function AuthModal() {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot),
    [open, setOpen] = useState(false),
    [switching, setSwitching] = useState(false),
    [confirmLogout, setConfirmLogout] = useState(false),
    [, setError] = useActionNotice(''),
    [busy, setBusy] = useState<string | null>(null),
    [recent, setRecent] = useState<SyncBattle[]>([]),
    [reports, setReports] = useState<SyncBattle[]>([]);
  const [effect,showEffect]=useState<EffectNotice|null>(null);
  const saveEpoch = useGameStore(s => s.inventorySaveEpoch);
  const tab = useGameStore(s => s.activeTab);
  useBattleScene(open);
  // A report queued for an earlier tab must not appear over a different task.
  useEffect(() => { setReports([]); }, [tab]);
  useEffect(() => { setRecent([]); setReports([]); showEffect(null); }, [status.generation, saveEpoch]);
  useSyncExternalStore(accountMemory.subscribe, accountMemory.snapshot);
  const accounts = accountMemory.list(syncClient.getApiBaseUrl());
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SETTINGS_EVENT, show);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, show);
  }, []);
  const run = async (label: string, task: () => Promise<void>) => {
    setError('');
    setBusy(label);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : '暂时无法完成，请稍后再试', 'cinnabar');
    } finally {
      setBusy(null);
    }
  };
  const pick = (account: RememberedAccount) => run(account.username, async () => {
    if (account.username === status.username) return;
    if ((await switchTo(account)) === 'needs_password') {
      // 没有保存密码：退出到登录页，由登录页预填账号补密码。
      await signOut();
      return;
    }
    setSwitching(false);
    setOpen(false);
    floatText(`已切换到 ${account.profile ? formatPlayerTag(account.profile) : account.username}`, 'jade');
  });
  const logout = () => run('logout', async () => {
    await signOut();
    setConfirmLogout(false);
    setOpen(false);
  });
  useEffect(() => {
    const listener = (event: Event) => {
      const response = (event as CustomEvent<SyncResponse>).detail;
      const scene = currentBattleScene(), generation = syncClient.getSnapshot().generation;
      const epoch = useGameStore.getState().inventorySaveEpoch;
      // 晚一个微任务再收：页面监听器在同一次派发里登记自己接手的回执。
      queueMicrotask(() => {
        if (generation !== syncClient.getSnapshot().generation || epoch !== useGameStore.getState().inventorySaveEpoch) return;
        const background = isBackgroundReceipt(response) || scene !== currentBattleScene();
        const battles: SyncBattle[] = [];
        const autoplay: SyncBattle[] = [];
        for (const value of response.actionResults) {
          if (!value || typeof value !== 'object') continue;
          const claimed = isReceiptClaimed(value);
          const first = battles.length;
          const r = value as Partial<Pick<ExploreDetail, 'battles' | 'domination' | 'chain' | 'setback' | 'reputationGained'>> & {
            source?:string;
            remainingMs?:number;
            report?: BattleResult;
            reputation?: number;
            reward?: MapReward;
            text?: string;
            success?: boolean;
            patterned?: boolean;
            kind?: string;
            golemId?: string;
            won?: boolean;
            itemId?:string;
            gainMicro?:string;
            layersAdvanced?:number;
            trial?: TrialDetail['trial'];
            fateRemark?: string;
          };
          // The tribulation ceremony owns both outcomes, including its demon battle.
          if (r.kind === 'realm-tribulation') continue;
          if (r.report) {
            const guard = r.kind === 'commerce_golem' && r.golemId ? getCommerceGolem(r.golemId) : undefined;
            const floor = guard && COMMERCE_CONFIG.floors.find(f => f.guard.id === r.golemId);
            const trial = r.trial;
            const devoured=r.source==='spiritPool';
            const scene: BattleSceneRef | undefined = devoured ? {id:'cloud_beast',kind:'commerce'} : floor ? {id:`commerce.${floor.id}`,kind:'commerce'}
              : trial?.type === 'arena' ? {id:`swordArena.${trial.sectId}`,kind:'trial'}
              : trial?.type === 'forbidden' ? {id:`forbidden.${trial.floor}`,kind:'trial'}
              : trial?.type === 'tower' ? {id:'tower',kind:'trial',subtitle:`第 ${trial.floor} 层`}
              : undefined;
            const outcome=guard&&floor?{
              title:r.won?'挑战胜利':'挑战失利',
              summary:r.won?`击败${guard.name}，万宝主阁第 ${floor.level} 层已解锁。`:`未能击败${guard.name}，主阁进度不变。`,
              note:r.won?(floor.preview?'此层货架尚未开放。':'可前往万宝主阁查看新货。'):'可提升灵根、修炼功法后再来挑战。'
            }:undefined;
            battles.push({ scene, outcome, settlementNote: devoured ? '重伤 '+Math.ceil((r.remainingMs??0)/60000)+' 分钟，无法渡劫或重返坊市。' : r.reputation ? `声望 +${r.reputation}` : undefined, report: r.report, title: devoured?'天地灵池 · 吞云兽':guard ? `${guard.name}战报` : undefined });
          }
          // 秘境战斗自带标题（守关 Boss、段末精英、执法弟子截杀等），沿用之。
          if (r.battles) battles.push(...r.battles.map(({ report, title, realmId, cityId, kind }, i) => ({ report,
            scene: cityId ? {id:cityId, subtitle:title?.split(' · ').at(-1)} : realmId ? {id:`map.${realmId}`, kind:kind==='elite'?'boss' as const:kind} : undefined,
            title: typeof title === 'string' ? title : undefined,
            settlementNote: i === r.battles!.length - 1 ? explorationSettlement(r) : undefined,
            reward: i === r.battles!.length - 1 && r.reward && Number.isSafeInteger(r.reward.spiritStones) && Array.isArray(r.reward.items) ? r.reward : undefined,
          })));
          if (background || claimed) continue;
          if (battles.length > first) {
            autoplay.push(...battles.slice(first));
            continue;
          }
          if(r.itemId && Object.hasOwn(SECT_PROGRESSION.retreat.tokens,r.itemId) && r.gainMicro && /^\d+$/.test(r.gainMicro)){
            const points=BigInt(r.gainMicro)/BigInt(CULTIVATION_MICROS_PER_POINT);
            showEffect({title:'闭关圆满',summary:'修为 +'+points.toLocaleString('zh-CN'),
              note:`已消耗${getItemConfig(r.itemId)?.name} ×1${r.layersAdvanced?' · 连升 '+r.layersAdvanced+' 层':''}，不占宗门闭关次数。`});
          }
          if (r.fateRemark) floatText(r.fateRemark, 'gold');
          else if (r.patterned) floatText('丹纹凝成，极品入戒', 'gold');
          else if (r.success === false && !('message' in r)) floatText('未能完成，请调整后再试', 'cinnabar');
          else if (r.text && !r.reward?.items?.length && r.kind !== 'sweep') floatText(r.text, 'jade');
        }
        if (battles.length) setRecent(battles);
        if (autoplay.length && !document.hidden && useGameStore.getState().activeTab !== 'bag') setReports(autoplay);
      });
    };
    window.addEventListener('xianxia-sync-results', listener);
    return () => window.removeEventListener('xianxia-sync-results', listener);
  }, []);
  const profile = status.profile;
  const dark = useGameStore(s=>s.isDark);
  const [practice, setPractice] = useState(false);
  useEffect(()=>{
    if(profile && useImageDownload.getState().phase==='idle') void restoreImages();
  },[profile]);
  return (
    <>
      <SettingsButton onClick={() => setOpen(true)} />
      <ScrollModal scene closePosition="top-right" className="ct-dialog ct-settings" open={open} title="系统设置" onClose={() => { setOpen(false); setSwitching(false); setConfirmLogout(false); }}>
        <ScrollArea label="系统设置">
          <div className="ct-account"><section className="settings-account" aria-label="当前账号">
            <PlayerAvatar profile={profile} size="md" />
            <div className="settings-account-text">
              <strong>
                {profile ? profile.displayName : '未定道号'}
                {profile && <small>#{profile.playerNo}</small>}
              </strong>
              <span>
                {profile && <SealBadge variant="jade">{PLAYER_GENDER_LABEL[profile.gender]}</SealBadge>}
                账号 {status.username}
              </span>
            </div>
          </section>
          <div className="settings-account-actions">
            <SealButton variant="ink" disabled={!!busy} aria-expanded={switching} onClick={() => { setSwitching((v) => !v); setConfirmLogout(false); }}>
              切换账号
            </SealButton>
            <SealButton variant="cinnabar" disabled={!!busy} onClick={() => { setConfirmLogout(true); setSwitching(false); }}>
              退出登录
            </SealButton>
          </div>
          </div>
          {switching && (
            <div className="settings-switch-foot">
              <AccountList
                accounts={accounts}
                current={status.username}
                busy={busy && busy !== 'logout' ? busy : null}
                onPick={(account) => void pick(account)}
                onForget={(account) => accountMemory.forget(account.apiBaseUrl, account.username)}
              />
              <SealButton variant="ink" disabled={!!busy} onClick={() => void run('other', async () => { await signOut({ blankForm: true }); setOpen(false); })}>
                登录其他账号
              </SealButton>
            </div>
          )}
          {confirmLogout && (
            <div className="settings-switch-foot" role="group" aria-label="确认退出登录">
              <p className="sect-intro">
                {status.pending ? `还有 ${status.pending} 项操作未同步，退出前会先同步。` : '退出后回到登录页，进度已保存在云端。'}
              </p>
              <SealButton variant="cinnabar" disabled={!!busy} onClick={() => void logout()}>
                {busy === 'logout' ? '正在同步' : '确认退出'}
              </SealButton>
            </div>
          )}

          <div className="sync-strip" aria-label="同步状态">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
              className={status.busy ? 'animate-spin' : ''}
            >
              {status.busy ? (
                <path d="M20 12a8 8 0 1 1-8-8m0-2v4" />
              ) : (
                <>
                  <circle cx="12" cy="12" r="9" />
                  {status.online && <path d="m7 12 3 3 7-7" />}
                </>
              )}
            </svg>
            <SealBadge variant={status.online ? 'jade' : 'ink'}>{status.online ? '云端' : '未连接'}</SealBadge>
            <span role="status">
              {status.message}
              {status.pending ? ` · 待存 ${status.pending}` : ''}
            </span>
            <SealButton variant="ink" disabled={status.busy || !status.online} onClick={() => void syncClient.syncNow()}>
              立即同步
            </SealButton>
          </div>
          <GameButton skin="custom" className="ct-banner" aria-label="小游戏练习" onClick={()=>setPractice(true)}>
            <strong>小游戏练习</strong><span>自选难度 · 无奖励</span><b aria-hidden="true">›</b>
          </GameButton>
          <div className="ct-pref">
            <div className="ct-row"><span>昼夜主题</span>
              <GameButton skin="custom" aria-label="切换昼夜主题" className="ct-theme" aria-pressed={dark} onClick={()=>useGameStore.getState().toggleTheme()}>
                <span>白昼</span><span>夜色</span>
              </GameButton>
            </div>
            <AudioControls />
            <BattleMotionSetting />
          </div>
          {recent.length > 0 && <SealButton variant="ink" onClick={() => {
            setOpen(false);
            setReports(recent.map(({outcome,...battle})=>battle));
          }}>查看最近战报</SealButton>}
          <div className="ct-resources">
            <UpdateControls disabled={!!busy} />
            <AssetDownload />
          </div>
        </ScrollArea>
      </ScrollModal>
      <ScrollModal scene closePosition="top-right" className="ct-dialog" open={open && practice} title="小游戏练习" onClose={()=>setPractice(false)}>
        <Practice />
      </ScrollModal>
      <BattleReportModal
        report={reports[0]?.report ?? null}
        title={reports[0]?.title ?? '战报'}
        scene={reports[0]?.scene}
        reward={reports[0]?.reward}
        settlementNote={reports[0]?.settlementNote ?? '结果已由服务端结算，回放不重复发奖。'}
        onClose={() => {if(reports[0]?.outcome)showEffect(reports[0].outcome);setReports((r) => r.slice(1));}}
      />
      <ScrollModal open={!!effect} title={effect?.title??''} onClose={()=>showEffect(null)}>
        <h3 className="text-center text-xl">{effect?.summary}</h3>
        <p className="sect-intro">{effect?.note}</p>
      </ScrollModal>
    </>
  );
}

function BattleMotionSetting() {
  const { pref } = useBattleMotion();
  const options: [BattleMotionPref, string][] = [['system', '跟随系统'], ['full', '完整演出'], ['reduced', '减少动态']];
  return (
    <div className="ct-row" role="radiogroup" aria-label="战斗演出动态">
      <span>战斗演出</span>
      <div className="ct-motion">
        {options.map(([value, label]) => (
          <GameButton skin="custom" key={value} role="radio" aria-checked={pref === value}
            onClick={() => setBattleMotion(value)}>{label}</GameButton>
        ))}
      </div>

    </div>
  );
}

import { ConfirmButton } from '../game/ConfirmButton';
import { ActionNotice } from '../game/ActionNotice';
import {useRef, useState} from 'react';
import {getExpeditionCheckpoint, getSecretRealmConfig, MAP_CONFIG, type PlayerState, type SecretRealmId} from '@xianxia/shared';
import {ScrollModal, SealButton} from '../game';
import './expedition-restart.css';

/** Both expedition layouts must disclose lost progress before submitting the existing restart action. */
export function ExpeditionRestart({player, realmId, busy, onRestart}: {
  player: PlayerState; realmId: SecretRealmId; busy: boolean; onRestart: () => Promise<unknown>;
}) {
  const [preview, setPreview] = useState<{realmId: SecretRealmId; exploration: number; checkpoint: number; nonce: number} | null>(null);
  const [working, setWorking] = useState(false), [error, setError] = useState('');
  const inFlight = useRef(false);
  const progress = player.mapProgress.realms[realmId], checkpoint = getExpeditionCheckpoint(progress.exploration);
  const unavailable = busy || working || !!player.mapProgress.pendingSecretEncounter || progress.bossDefeated || progress.exploration === checkpoint;
  const stale = !!preview && (preview.realmId !== realmId || preview.exploration !== progress.exploration || preview.nonce !== player.mapProgress.actionNonce);
  const close = () => {if (!inFlight.current) {setPreview(null); setError('');}};
  async function confirm() {
    if (!preview || stale || unavailable || inFlight.current) return;
    inFlight.current = true; setWorking(true); setError('');
    try {await onRestart(); setPreview(null);}
    catch {setError('尚未确认重新开始的结果，请先核对当前进度。');}
    finally {inFlight.current = false; setWorking(false);}
  }
  return <>
    <SealButton variant="ink" disabled={unavailable} onClick={() => {
      setError(''); setPreview({realmId, exploration: progress.exploration, checkpoint, nonce: player.mapProgress.actionNonce});
    }}>重新开始</SealButton>
    <small>{progress.exploration === checkpoint ? '已在本段起点' : `重打本段，从第 ${checkpoint + 1} 轮开始`}</small>
    <ScrollModal open={!!preview} title="重新开始本段？" closePosition="top-right" closeLabel="取消重新开始" onClose={close} className="expedition-restart-confirm">
      {preview && <>
        <p className="expedition-restart-warning">{getSecretRealmConfig(preview.realmId)!.name}：进度将从 <strong>{preview.exploration}/{MAP_CONFIG.explorationMax}</strong> 退回 <strong>{preview.checkpoint}/{MAP_CONFIG.explorationMax}</strong>，本段已推进的轮数需要重打。</p>
        <p>气血、灵力恢复全满，从第 {preview.checkpoint + 1} 轮重新开始。已完成段落和已获得奖励保留，本段机缘次数不会重置。不消耗精力。</p>
        {stale && <p role="alert">历练进度已变化，请取消后重新确认。</p>}
        <ActionNotice message={error} tone="cinnabar"/>
        <div className="expedition-restart-actions">
          <SealButton variant="ink" disabled={working} onClick={close}>继续历练</SealButton>
          <ConfirmButton risk="change" resetKey={preview.nonce} variant="cinnabar" disabled={unavailable || stale} onClick={() => void confirm()}>{working ? '正在重新开始…' : '确认重新开始'}</ConfirmButton>
        </div>
      </>}
    </ScrollModal>
  </>;
}

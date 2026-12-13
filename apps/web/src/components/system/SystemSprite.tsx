import { GameButton } from '../game/GameButton';
/**
 * 大厅里的系统小精灵：绕着打坐的宿主游走，不时停下张望；点击进入天机系统。
 * 有待办（签到、免费十连、可领取、可合成、宝箱）时头顶亮起印记。
 */
import { getSystemAttention } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { SpriteFigure } from './systemBits';

export function SystemSprite() {
  const player = useGameStore((s) => s.player);
  const setTab = useGameStore((s) => s.setActiveTab);
  const attention = getSystemAttention(player);
  return (
    <div className="sys-sprite-orbit" data-attention={attention.total > 0 || undefined}>
      <GameButton skin="custom" type="button" className="sys-sprite" onClick={() => setTab('system')}
        aria-label={`天机系统${attention.total ? `，${attention.total} 项待处理` : ''}`}>
        <span className="sys-sprite-glow" aria-hidden="true" />
        <span className="sys-sprite-body"><SpriteFigure talking={false} /></span>
        <span className="sys-sprite-trail" aria-hidden="true" />
        {attention.total > 0 && <span className="sys-sprite-badge" aria-hidden="true">{attention.total > 9 ? '9+' : attention.total}</span>}
        <span className="sys-sprite-name" aria-hidden="true">系统</span>
      </GameButton>
    </div>
  );
}

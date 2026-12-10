/**
 * 大厅里的系统小精灵：绕着打坐的宿主游走，不时停下张望；点击进入天机系统。
 * 有待办（签到、免费十连、可领取、可合成、宝箱）时头顶亮起印记。
 */
import { useEffect, useState } from 'react';
import { getSystemAttention } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { SpriteFigure } from './systemBits';

const WHISPERS = ['宿主，今日的修行可别落下。', '天机有感，抽一抽吧？', '子系统的资源该领了。', '活跃宝箱在等你。', '嘿，别光打坐，看看我！'];

export function SystemSprite() {
  const player = useGameStore((s) => s.player);
  const setTab = useGameStore((s) => s.setActiveTab);
  const attention = getSystemAttention(player);
  const [whisper, setWhisper] = useState<string | null>(null);
  useEffect(() => {
    let n = 0;
    const t = window.setInterval(() => {
      n++;
      const pick = attention.total > 0 ? (attention.free ? WHISPERS[1] : attention.claims ? WHISPERS[2] : attention.chests ? WHISPERS[3] : WHISPERS[0]) : WHISPERS[4];
      setWhisper(n % 2 ? pick : null);
    }, 9000);
    return () => window.clearInterval(t);
  }, [attention.total, attention.free, attention.claims, attention.chests]);
  return (
    <div className="sys-sprite-orbit" data-attention={attention.total > 0 || undefined}>
      <button type="button" className="sys-sprite" onClick={() => setTab('system')}
        aria-label={`天机系统${attention.total ? `，${attention.total} 项待处理` : ''}`}>
        <span className="sys-sprite-glow" aria-hidden="true" />
        <span className="sys-sprite-body"><SpriteFigure talking={!!whisper} /></span>
        <span className="sys-sprite-trail" aria-hidden="true" />
        {attention.total > 0 && <span className="sys-sprite-badge" aria-hidden="true">{attention.total > 9 ? '9+' : attention.total}</span>}
        <span className="sys-sprite-name" aria-hidden="true">系统</span>
      </button>
      {whisper && <span className="sys-sprite-whisper" aria-hidden="true">{whisper}</span>}
    </div>
  );
}

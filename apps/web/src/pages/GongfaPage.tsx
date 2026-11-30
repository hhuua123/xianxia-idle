import type { Ref } from 'react';
import { useGameStore } from '../stores/gameStore';
import { fmtInt } from '../lib/format';
import { GongfaLoadout } from '../components/gongfa/GongfaLoadout';
import { GongfaArena } from '../components/gongfa/GongfaArena';
import './gongfa.css';

export function GongfaPage({ backRef }: { backRef: Ref<HTMLButtonElement> }) {
  const player = useGameStore((state) => state.player);
  const training = useGameStore((state) => state.neishiPanel === 'training');
  const setPanel = useGameStore((state) => state.setNeishiPanel);
  const setTab = useGameStore((state) => state.setActiveTab);
  return (
    <>
      <header className="gongfa-header">
        <button
          type="button"
          className="gongfa-back"
          ref={backRef}
          onClick={() => setTab('cultivate')}
        >
          <span aria-hidden>← </span>返回大厅
        </button>
        <nav aria-label="功法功能">
          <button
            type="button"
            aria-pressed={!training}
            onClick={() => setPanel('skills')}
          >
            功法配招
          </button>
          <button
            type="button"
            aria-pressed={training}
            onClick={() => setPanel('training')}
          >
            演武木人桩
          </button>
        </nav>
        <span className="gongfa-qi">
          灵气储备 <strong>{fmtInt(player.spiritQi)}</strong>
        </span>
      </header>
      <div
        className="lobby-subview-content gongfa-content"
        key={training ? 'training' : 'skills'}
      >
        {training ? (
          <GongfaArena player={player} onLoadout={() => setPanel('skills')} />
        ) : (
          <GongfaLoadout player={player} onTraining={() => setPanel('training')} />
        )}
      </div>
    </>
  );
}

import { GameButton } from '../game/GameButton';
import { PhoneScrollArea } from '../phone/PhonePages';
import { useEffect, useState, type ReactNode } from 'react';

export function WorkshopLayout({ forging = false, blueprint = false, active, children }: { blueprint?:boolean; forging?: boolean; active: boolean; children: ReactNode }) {
  const tabs: Record<string, string> = { library: blueprint ? '芥子袋图谱' : forging ? '六器谱' : '丹方录', stage: forging ? '器鼎' : '丹炉', craft: '备料开炉' };
  const [panel, setPanel] = useState(blueprint?'library':'stage');
  useEffect(() => { if (active) setPanel('stage'); }, [active]);
  return <>
    <nav className="workshop-tabs" aria-label="工坊视图">
      {Object.entries(tabs)
        .map(([id, label]) => <GameButton skin="tab" fit key={id} aria-pressed={panel === id} onClick={() => setPanel(id)}>{label}</GameButton>)}
    </nav>
    <div className="alch-layout" data-panel={panel}><PhoneScrollArea label={tabs[panel]}>{children}</PhoneScrollArea></div>
  </>;
}

import { useEffect, useState, type ReactNode } from 'react';

export function WorkshopLayout({ forging = false, active, children }: { forging?: boolean; active: boolean; children: ReactNode }) {
  const [panel, setPanel] = useState('stage');
  useEffect(() => { if (active) setPanel('stage'); }, [active]);
  return <>
    <nav className="workshop-tabs" aria-label="工坊视图">
      {Object.entries({ library: forging ? '六器谱' : '丹方录', stage: forging ? '器鼎' : '丹炉', craft: '备料开炉' })
        .map(([id, label]) => <button key={id} aria-pressed={panel === id} onClick={() => setPanel(id)}>{label}</button>)}
    </nav>
    <div className="alch-layout" data-panel={panel}>{children}</div>
  </>;
}

import {getItemConfig,vessels} from '@xianxia/shared';
import { GameButton } from '../game/GameButton';
/** Visual catalog only: never grants ownership, grade or a crafting bonus. */
export const ALCHEMY_FURNACE_ART: Record<string, { src: string; name: string }> = {
  ...Object.fromEntries(vessels.alchemy.map(id=>[id,{src:getItemConfig(id)!.icon,name:getItemConfig(id)!.name}])),
  sect_bronze: { src: '/assets/alchemy/furnace-sect-bronze.png', name: '宗门公用丹炉' },
};
export interface AlchemyFurnaceVisual {
  visualId: string;
  name: string;
  gradeLabel?: string;
}
/** Equipped furnace queries can provide a stable visual ID without changing the stage background. */
export function AlchemyFurnace({ furnace, active = false, onChange, disabled = false }: { furnace?: AlchemyFurnaceVisual; active?: boolean; onChange?: () => void; disabled?: boolean }) {
  const art = ALCHEMY_FURNACE_ART[furnace?.visualId ?? 'sect_bronze'];
  return <div className="alch-furnace-object" data-active={active}>
    <div className="alch-embers" aria-hidden="true" />
    {art ? <img src={art.src} alt={furnace?.name ?? art.name} /> : <p>丹炉绘像待补</p>}
    <div className="alch-smoke" aria-hidden="true" />
    <span className="alch-furnace-caption">{furnace?.name ?? art?.name}{furnace?.gradeLabel && ` · ${furnace.gradeLabel}`}{onChange && <GameButton skin="custom" type="button" aria-label="更换丹炉" disabled={disabled} onClick={onChange}>更换</GameButton>}</span>
  </div>;
}

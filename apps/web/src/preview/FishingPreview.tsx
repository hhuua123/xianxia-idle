import { useState } from 'react';
import { createInitialPlayerState, emptyFishing, executeFishing, FISHING, type FishingCommand } from '@xianxia/shared';
import { FishingGround } from '../components/fishing/FishingGround';

/** 试玩页：?fishingPreview=dawn|day|dusk|night，加 &king 则下一尾上钩的必是鱼王，不读写真实存档。 */
export default function FishingPreview() {
  const [shift] = useState(() => {
    const band = FISHING.bands.find(b => b.id === new URLSearchParams(location.search).get('fishingPreview'));
    if (!band) return 0;
    const hour = (Date.now() / 3600000 + 8) % 24;
    return (band.from + 1 - hour) * 3600000;
  });
  const [player, setPlayer] = useState(() => {
    const p = createInitialPlayerState();
    p.realm = { ...p.realm, realmId: 'qi', periodIndex: 2 };
    if (new URLSearchParams(location.search).has('king')) p.fishing = { ...emptyFishing(), kingDry: 50, landed: 50,
      fish: { qingbeiji: { count: 50, best: 60, firstDay: 20000, flawless: 0, kings: 0 } } };
    return p;
  });
  const now = () => Math.floor(Date.now() + shift);
  const run = async (command: FishingCommand) => {
    const [keyLow, keyHigh] = crypto.getRandomValues(new Uint32Array(2));
    const result = executeFishing(player, command, { keyLow, keyHigh }, now());
    if (!result.ok) return { reason: result.reason, message: result.reason };
    setPlayer(result.nextState);
    return null;
  };
  return <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column' }}>
    <FishingGround player={player} now={now} run={run} onBack={() => location.assign('/')} />
  </div>;
}

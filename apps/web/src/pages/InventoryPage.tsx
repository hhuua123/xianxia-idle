import { GameNumber } from '../components/game/GameNumber';
import { useState, type CSSProperties } from 'react';
import {
  ITEM_CATEGORIES,
  CRAFTING_CONFIG,
  BREAKTHROUGH_PILLS,
  getGearConfig,
  SKILLS,
  ITEM_QUALITIES,
  getItemConfig,
  getBatchSalePlan,
  resourceUnits,
  type ItemCategory,
  type ItemQuality,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { Icon } from '../components/ui';
import { ScrollCard, SealButton, SealBadge, ScrollModal, floatText } from '../components/game';
export function InventoryPage() {
  const growthAction = useGameStore((s) => s.growthAction);
  const skillAction = useGameStore((s) => s.skillAction);
  const player = useGameStore((s) => s.player),
    sell = useGameStore((s) => s.sellInventory),
    lock = useGameStore((s) => s.lockItem);
  const [category, setCategory] = useState<ItemCategory>('equipment'),
    [quality, setQuality] = useState<ItemQuality>('common'),
    [selectedId, setSelectedId] = useState<number | null>(null),
    [saleOpen, setSaleOpen] = useState(false),
    [notice, setNotice] = useState('');
  const items = player.inventory.filter((i) => getItemConfig(i.itemId)?.category === category),
    selected = player.inventory.find((i) => i.instanceId === selectedId),
    selectedConfig = selected ? getItemConfig(selected.itemId) : undefined,
    plan = getBatchSalePlan(player, quality);
  return (
    <div className="space-y-5">
      <div className="game-page-title">
        <h1>内视 · 纳戒</h1>
        <SealBadge variant="gold">
          灵石 <GameNumber value={resourceUnits(player.resources.spiritStone)} />
        </SealBadge>
      </div>
      <p className="sect-intro">
        一物一念，收入方寸。锁定的物品不会被批量出售，也不会作为丹药消耗。
      </p>
      {notice && (
        <p role="status" className="sect-notice">
          {notice}
        </p>
      )}
      <nav className="inventory-tabs" aria-label="纳戒分类">
        {ITEM_CATEGORIES.map((c) => (
          <SealButton
            key={c.id}
            variant={category === c.id ? 'jade' : 'ink'}
            aria-pressed={category === c.id}
            onClick={() => setCategory(c.id as ItemCategory)}
          >
            {c.name}{' '}
            <span className="tabular-nums">
              {player.inventory
                .filter((i) => getItemConfig(i.itemId)?.category === c.id)
                .reduce((sum, i) => sum + i.quantity, 0)}
            </span>
          </SealButton>
        ))}
      </nav>
      <ScrollCard className="inventory-panel">
        <h2 className="sect-subtitle">
          {ITEM_CATEGORIES.find((c) => c.id === category)?.name}
        </h2>
        {items.length ? (
          <ul className="inventory-grid">
            {items.map((entry) => {
              const cfg = getItemConfig(entry.itemId)!;
              return (
                <li
                  key={entry.instanceId}
                  style={
                    {
                      '--item-quality': `var(--quality-${cfg.quality})`,
                    } as CSSProperties
                  }
                >
                  <SealButton
                    variant="ink"
                    className="inventory-slot"
                    onClick={() => setSelectedId(entry.instanceId)}
                    aria-label={`查看${cfg.name}`}
                  >
                    <Icon src={cfg.icon} alt="" className="inventory-item-icon" />
                    <strong>{cfg.name}</strong>
                    <span>
                      {ITEM_QUALITIES.find((q) => q.id === cfg.quality)?.name} · ×
                      {entry.quantity}
                    </span>
                    {entry.locked && <SealBadge variant="gold">已锁定</SealBadge>}
                  </SealButton>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="inventory-empty">
            此页尚无藏物。拜师可得入门礼，宗门坊市与藏书阁可换取物资。
          </p>
        )}
      </ScrollCard>
      <ScrollCard variant="gold" className="space-y-4">
        <h2 className="sect-subtitle">整理藏物</h2>
        <p className="sect-intro">
          选择出售品质上限。批量出售会检查全部五个分页，跳过锁定、超出品质及零售价物品。
        </p>
        <div className="inventory-qualities" role="group" aria-label="出售品质上限">
          {ITEM_QUALITIES.map((q) => (
            <SealButton
              key={q.id}
              variant="ink"
              aria-pressed={quality === q.id}
              className="quality-choice"
              style={{ '--item-quality': `var(--quality-${q.id})` } as CSSProperties}
              onClick={() => setQuality(q.id as ItemQuality)}
            >
              {q.name}
            </SealButton>
          ))}
        </div>
        <p className="sect-meta">
          可售 {plan?.soldCount ?? 0} 件 · 预计获得{' '}
          <GameNumber value={plan?.spiritStones ?? 0} /> 灵石
        </p>
        <SealButton
          variant="gold"
          className="w-full"
          disabled={!plan?.soldCount}
          onClick={() => setSaleOpen(true)}
        >
          按品质批量出售
        </SealButton>
      </ScrollCard>
      <ScrollModal
        open={!!selectedConfig}
        title={selectedConfig?.name ?? '物品详情'}
        onClose={() => setSelectedId(null)}
      >
        {selectedConfig && selected && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Icon src={selectedConfig.icon} alt="" className="h-16 w-16" />
              <div>
                <SealBadge
                  variant="ink"
                  style={{ color: `var(--quality-${selectedConfig.quality})` }}
                >
                  {ITEM_QUALITIES.find((q) => q.id === selectedConfig.quality)?.name}
                </SealBadge>
                <p className="sect-meta">
                  持有 {selected.quantity} · 单件售价{' '}
                  <GameNumber value={selectedConfig.sellPrice} suffix=" 灵石" />
                </p>
              </div>
            </div>
            <p className="text-sm leading-7">{selectedConfig.description}</p>
            {selectedConfig.exclusiveSectId && (
              <p className="text-xs text-[var(--accent-cinnabar)]">
                专属秘籍在叛离所属宗门时收回，锁定不能免除断承。
              </p>
            )}
            {getGearConfig(selected.itemId) && (
              <SealBadge variant="gold">强化 +{selected.enhanceLevel} · 换装无损继承</SealBadge>
            )}
            {(CRAFTING_CONFIG.companions.some((c) => c.contractItemId === selected.itemId) ||
              (selectedConfig.category === 'pill' &&
                !BREAKTHROUGH_PILLS.some(
                  (p) =>
                    selected.itemId === p.id ||
                    selected.itemId === p.id + CRAFTING_CONFIG.patternedSuffix,
                ))) && (
              <SealButton
                variant="gold"
                className="w-full"
                onClick={() => {
                  const r = growthAction({
                    type: CRAFTING_CONFIG.companions.some(
                      (c) => c.contractItemId === selected.itemId,
                    )
                      ? 'contract'
                      : 'usePill',
                    instanceId: selected.instanceId,
                  });
                  setNotice(r.message);
                  if (r.ok) {
                    floatText(r.message, 'gold');
                    setSelectedId(null);
                  }
                }}
              >
                {selectedConfig.category === 'pill' ? '服用丹药' : '契约灵兽'}
              </SealButton>
            )}
            {(getGearConfig(selected.itemId) ||
              SKILLS.some((s) => s.manualItemId === selected.itemId)) && (
              <SealButton
                variant="gold"
                className="w-full"
                onClick={() => {
                  const result = skillAction({
                    type: getGearConfig(selected.itemId) ? 'gear' : 'learn',
                    instanceId: selected.instanceId,
                  });
                  setNotice(result.message);
                  if (result.ok) {
                    floatText(result.message, 'gold');
                    setSelectedId(null);
                  }
                }}
              >
                {getGearConfig(selected.itemId) ? '穿戴装备' : '研习秘籍'}
              </SealButton>
            )}
            <SealButton
              variant={selected.locked ? 'ink' : 'jade'}
              className="w-full"
              onClick={() => {
                const result = lock(selected.instanceId);
                setNotice(result.message);
                if (result.ok) floatText(result.message, 'jade');
              }}
            >
              {selected.locked ? '解锁物品' : '锁定物品'}
            </SealButton>
          </div>
        )}
      </ScrollModal>
      <ScrollModal
        open={saleOpen}
        title="出售藏物 · 请核对"
        onClose={() => setSaleOpen(false)}
      >
        <div className="space-y-4">
          <p className="text-sm leading-7">
            将出售全部五个分页中，品质不高于
            {ITEM_QUALITIES.find((q) => q.id === quality)?.name}
            的未锁定物品，共 {plan?.soldCount ?? 0} 件，获得{' '}
            <GameNumber value={plan?.spiritStones ?? 0} /> 灵石。此操作将移除这些物品。
          </p>
          <SealBadge variant="jade">锁定物品保留</SealBadge>
          <SealButton
            variant="gold"
            className="w-full"
            disabled={!plan?.soldCount}
            onClick={() => {
              const result = sell(quality);
              setNotice(result.message);
              if (result.ok) floatText(result.message, 'gold');
              setSaleOpen(false);
            }}
          >
            确认出售
          </SealButton>
        </div>
      </ScrollModal>
    </div>
  );
}

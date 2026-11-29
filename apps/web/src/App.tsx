import { REALMS, SHARED_VERSION, TIME } from '@xianxia/shared';

/**
 * Ticket 1.1 工程骨架自检页：
 * 仅验证 @xianxia/shared 引用链路与核心时间常量的数据驱动输出，
 * 完整 5 大主 Tab UI 在 Phase 2 按派单实现。
 */
export default function App() {
  const realmNames = REALMS.map((r) => r.name).join(' · ');

  return (
    <div className="min-h-dvh bg-[#F5F2EB] px-4 py-10 text-[#232526]">
      <main className="mx-auto w-full max-w-2xl">
        <header className="mb-8 text-center">
          <p className="text-xs tracking-[0.35em] text-[#6B6860]">现代极简国风 · 放置修仙</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-wide">
            修仙放置 · 川国篇
          </h1>
          <p className="mt-2 text-sm text-[#6B6860]">
            Phase 1 · Ticket 1.1 工程骨架自检
            <span className="ml-2 rounded-full border border-[#E3DDD1] bg-[#FCFBF8] px-2 py-0.5 text-xs text-[#B58938]">
              shared v{SHARED_VERSION}
            </span>
          </p>
        </header>

        <section className="rounded-xl border border-[#E3DDD1] bg-[#FCFBF8] p-6">
          <h2 className="mb-4 text-sm font-medium tracking-widest text-[#2E7D6B]">
            时间法则（数据驱动常量）
          </h2>
          <dl className="space-y-3 text-sm">
            <div className="flex items-baseline justify-between gap-4 border-b border-[#E3DDD1] pb-3">
              <dt className="text-[#6B6860]">现实时长 → 游戏时间</dt>
              <dd className="font-medium tabular-nums">
                {TIME.realSecondsPerGameYear / 3600} 小时 = 1 年
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-[#E3DDD1] pb-3">
              <dt className="text-[#6B6860]">单次离线结算上限</dt>
              <dd className="font-medium tabular-nums">
                {TIME.maxOfflineSeconds / 3600} 小时 ={' '}
                {TIME.maxOfflineSeconds / TIME.realSecondsPerGameYear} 游戏年
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[#6B6860]">川国境界链</dt>
              <dd className="text-right font-medium">{realmNames}</dd>
            </div>
          </dl>
        </section>

        <p className="mt-6 text-center text-xs text-[#6B6860]">
          @xianxia/shared 已联通：境界、寿元与时间常量均来自 packages/shared/config/realms.json
        </p>
      </main>
    </div>
  );
}

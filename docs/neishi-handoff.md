# 川国修仙录内视整改交接

- 任务范围为 NEISHI-01～05，开发分支为 `feat/neishi-redesign`。
- BASE_SHA 为 `7f26b901fe53dc102fca8fe01f0f18e0dce76e71`。这是本地纳戒与商盟预览集成点，包含纳戒 `f7531d4` 和 T4.11 商盟工作。本轮没有重新合并两条线。
- 完整 HEAD_SHA 见交付包 `REVIEW.txt`。也可在交付分支执行 `git log -1 --format=%H -- docs/neishi-handoff.md`。
- 审核请使用交接包原版 `03_Astra_review.txt`。以下是开发自测结果，独立审核尚未执行。

| 任务 | 实现 |
| --- | --- |
| NEISHI-01 人物总览 | 独立内视壳、人物与六槽、真实寿元和灵根、11 项属性、战力、主修与当前解锁的配招摘要。本命法宝与道藏入口，灵兽、功法和演武复用原页面。 |
| NEISHI-02 装备比较 | 以实例区分同名候选，使用 `previewInventoryEquip` 和共享属性计算；候选选择不写存档，确认重新预演。保留锁定可穿戴、强化继承、双强化拦截和卸下。可从当前槽筛选纳戒，返回时按新状态恢复。 |
| NEISHI-03 属性来源 | 每项可打开计算明细。共享结算依原顺序记录加算、乘算和前后值。前端对可定位来源提供跳转；展示舍入保留原值，图例解释可能存在的尾差。 |
| NEISHI-04 本命法宝温养 | 纯预演、材料保护、投入确认、累计及本阶经验与真实角色属性差值。联机等待对应动作回执，失败保留或恢复权威状态；宗门炼器继续使用同一套温养控制。 |
| NEISHI-05 校准与回归 | 四状态、四尺寸、深墨总览和额外移动端滚动位置。逐锚点量测、设计叠图、原始检查日志随包交付。 |

## 变更定位

- `apps/web/src/pages/NeishiPage.tsx` 与 `apps/web/src/components/neishi/` 承载总览、换装、来源、温养与响应式布局；`App.tsx` 只在内视入口挂专用壳。
- `gameStore.ts` 持有导航上下文和原动作入口。纳戒页只在内视提供上下文时显示返回内视，普通纳戒入口仍返回大厅。功法配招、研习后定位与演武沿用真实入口。
- `packages/shared/engine/stats.ts` 保留同一计算链；独立基线由改动前引擎生成，覆盖 11 项属性、战力和寿元衰朽。Power 的权重与浮点计算顺序保留。
- `packages/shared/engine/crafting.ts` 给原温养动作结果添加可辨识回执。没有新增存档字段、请求动作、API 或业务规则。同步客户端按已发送请求中的动作索引、标准化实例集合、铁、会话和版本匹配回执。离线使用同一引擎；HTTP 409/422 或缺少匹配回执时提示核对。
- `apps/server/tests/browserServer.ts` 为 Chrome 本地联调增加两份测试账号，模拟失败和已落库后丢回执；生产种子和存档不受影响。

## 素材

| 运行路径 | 字节 | SHA-256 |
| --- | ---: | --- |
| `apps/web/public/assets/neishi/neishi_character.webp` | 178980 | `eeb57070324dc02635fbc0daeccf0b0cf8c078763702d9f7f6d76624a0b4fe44` |
| `apps/web/public/assets/neishi/jade_life_cauldron.webp` | 197928 | `693df96fd3e167d22ef3d969564ee3e20ae1dbe210f332f8c56daa862eebcc6d` |
| `apps/web/public/assets/inventory/qinglan_sword.webp` | 106620 | `c23e30ebc1cab9d13bad095d7fb09095b88b2a88a2b2b3120717651862497a9e` |

三份原图按附件清单核对文件字节、分辨率、RGBA 及 alpha 通道哈希。新剑图仅匹配 `gift_sword`、`baiyushan_blade` 和 `zixiaodi_blade`。刀和短刃保留原图回退，其余五槽沿用已通过的纳戒详情图。

## 运行证据

`screens/{1920,1366,1280,375}-{overview,compare,sources,nurture}.png` 为实际 Chrome 截图，另附 `1920-overview-dark.png` 及移动端属性和鼎图的滚动位置。测试用真实配置生成元婴初期土灵根角色、六件装备、一个出战招式和一阶 40 经验本命法宝。投入两件未强化白装和 10 份玄铁，预演增加 40 经验，升二阶后本阶 30/100，累计 80。候选包括同名剑、锁定剑和已强化剑，可核对继承、锁定及双强化规则。截图绑在测试断言后的当前状态，生产配置没有加入展示样本。

`comparisons/` 附四组 50% 叠图与并排图。主尺寸按 1920×1080、设备缩放 1 校准，已测主锚点最大误差 5.016 CSS px，阈值 8。截图允许真实角色和属性数值、动态槽位、批准装备图、无衬线数字与窄屏交互排版的差异。

运行命令及结果见 `REVIEW.txt` 与 `logs/`。改单前全量单测 657 项。改单后 `pnpm typecheck`、663 项 Vitest 和 `pnpm build:web` 通过。构建仍报告基线已有的 Zod 注释和 Vite 单块大小警告。Chrome 联机回归运行在本地 Fastify 测试服务及内存存储上。没有合并、推送或部署。

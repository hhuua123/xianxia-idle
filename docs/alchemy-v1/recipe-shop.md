# 丹方与长老限售 V2（开发阶段）

日期：2026-12-07。基线 main d43bd504d02d874f3201dbd5c86c8260a9eb0326，基于现有未提交炼丹改动继续开发；没有清理或提交协作者文件。

## 规则

- 炼丹师资格与已掌握丹方双重校验，无公共丹方。
- 在本宗炼丹长老「丹方与丹药」购买；买丹、买丹方不要求炼丹师资格，实际炼制仍需品数。
- 仅保留标准方，一次购买永久掌握。引阶方已按用户决定取消，前境材料不再替代本境材料；旧引阶方请求拒绝且不扣费。
- 成品限售筑基、金丹，元婴只售丹方。未新增旧练气丹药价格或新的练气属性丹。
- 原公共 growth/craft 动作在本地 store 与服务端 replay 均拒绝；历史纯函数与旧丹药使用/属性记录保留。
- 每角色共享日账，使用 sect.dayIndex（既有 UTC+8 权威日），换宗门不刷新。每次购买按执行时当日重新校验。
- 属性丹每种一颗且跨境界所有属性丹合计三颗/日；其他按每种丹药日限。
- 不增加考核炼制次数、不产出丹纹，不允许客户端指定价格/收益。购买数量范围1..20，实际仍受日限、余额和纳戒容量约束；失败整笔不变。

## 固定价格（灵石整点）

|类别|筑基丹方|金丹丹方|元婴丹方|筑基每颗|金丹每颗|每种每日|
|---|---:|---:|---:|---:|---:|---:|
|破境|1200|2400|6000|130|220|3|
|心魔|1800|3600|8000|200|330|2|
|灵兽|800|1600|4800|85|155|4|
|属性（每种）|1200|2400|6000|130|220|1|

价格版本1，规则版本2。副本材料按当前出售价格估值；洞府灵草10份折合1灵石仅用于成本估算，不添加兑换通道。期望每炉10颗；筑基上述四类单颗估算成本42/66/28/42，金丹72/108/51/72。成品售价约成本3倍，均由静态配置读取。

## 开发旧档处理

按用户批准取消旧资格，不做补偿：缺少 rulesVersion=2 的旧 alchemy 记录重置 rank、apprenticed、crafted、categories，丹方及新日账为空。保留 affinity、used、动作序号和最后回执，其他背包/资源/装备/进度原样保留。新规则取得资格后不会在刷新时再次清除。

本地读档与云端 prepareCloudPlayerSave 共用 normalizeAlchemy；getAlchemy 也在规则查询时防止旧资格生效。初始状态没有默认丹方。旧待处理消费使用旧报价会拒绝，不会被重新报价执行；不清理未知结果事务。

## 接口

沿用 growth/alchemy 权威队列、requestId、actionId、quote 和回执：
- intent {type:'buyManual',recipeId:'foundation_breakthrough'}
- intent {type:'buyPill',itemId:'pojing_pill_2',quantity:1}
- getAlchemyShop 返回真实价格、已学状态、每种剩余额度。
- knowsAlchemyRecipe 映射标准/引阶；getAlchemyPlan 返回 alchemy_recipe_required。

前端只收到匹配动作、报价、请求版本和实际商品/数量的回执才显示成功。缺回执/网络未知保留原请求，就地核对；刷新后从同一队列恢复，不重复消费。

丹方独立实物样式、额外获取渠道不在本次范围。暂沿用现有长老对话、品级名称、纸卷货架和二次确认。

## 验证

日志保存在 /private/tmp/alchemy-shop-{typecheck,tests,browser,build-web,build-server}.log，最终结果见本次交付。新增共享经济/日限/资格测试、真实 Fastify HTTP 重试测试、375/1280 深浅主题购买与炼丹闭环、缺回执刷新恢复、旧档资格撤销。此为开发自测，不代替独立审核。

### 本次实际检查结果

- `pnpm typecheck`：退出0。
- `pnpm test`：退出0；shared 1036、web 254、server 54，合计1344。
- 最后补充旧公共制丹退役的409/零扣费/零作弊记录检查：`pnpm --filter server exec vitest run tests/alchemyHttp.test.ts` 4项通过、退出0；日志 `/private/tmp/alchemy-shop-http-final.log`。
- `pnpm build:web` 与 `pnpm --filter server build`：退出0；有现存大包体积警告。
- Chrome：alchemyShop/alchemyV1/sectNpcDialog/craftingPreservation 18项通过；补充旧资格读档后的 alchemyShop 6项通过（其中5项重复，合计19个不同用例）。最终日志 `/private/tmp/alchemy-shop-browser-final.log`。
- 页面证据：`/private/tmp/alchemy-shop-375-light.png`、`alchemy-shop-375-dark.png`、`alchemy-shop-1280-light.png`、`alchemy-shop-1280-dark.png`。
- 固定本地入口 http://localhost:5190 返回200。本次没有修改用户浏览器存档来制造测试条件；浏览器用例使用隔离测试账户与端口。
- 尚未独立审核，未提交、推送或部署；继续保留 main 工作区已有改动。

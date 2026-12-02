# 属性系统 V1 战斗复核

运行环境为本仓库实际 shared 配置及 `runBattle`。83 个定义各跑一粒固定种子并核对静态参数，关键样本每组 200 场，使用相同种子序列 `{keyLow:1..200,keyHigh:685851}`。同种子复跑战报一致，输入保持原值。

默认组保留归元吐纳诀和流云斩一重。配装组加入青云剑宗、完成一轮巡山、兑换并学习断岳斩一重，保留既有宗门主修。购买与强化走实际共享入口，资金和铁的初始余额由测试夹具预置。试炼角色的境界与既往进度为夹具。装备从挑战前已经开放的货架购买，升阁用上一次真实胜利的解锁状态。

| 敌方 | 玩家节点 | 六件套 | 胜 / 负 / 未决 | P50 / P90 | 神识回退 | 先手 |
| --- | --- | --- | --- | --- | --- | --- |
| training/dummy/body | 凡人 1 期 1 层 | 无 | 0 / 200 / 0 | 10 / 16 | 208 | 0 / 200 |
| training/dummy/body | 锻体 1 期 1 层 | 无 | 198 / 2 / 0 | 13 / 16 | 0 | 200 / 200 |
| map/qingshilin/enemy/beast | 练气 1 期 1 层 | 无 | 200 / 0 / 0 | 3 / 4 | 0 | 200 / 200 |
| map/qingshilin/enemy/outlaw | 练气 1 期 1 层 | 无 | 200 / 0 / 0 | 4 / 6 | 0 | 200 / 200 |
| commerce/guard/wood | 练气 3 期 10 层 | 无 | 95 / 105 / 0 | 13 / 16 | 0 | 200 / 200 |
| commerce/guard/wood | 练气 3 期 10 层 | qi +0 | 200 / 0 / 0 | 3 / 4 | 0 | 200 / 200 |
| commerce/guard/wood | 练气 3 期 10 层 | qi +5 | 200 / 0 / 0 | 2 / 4 | 0 | 200 / 200 |
| commerce/guard/wood | 练气 3 期 10 层 | qi +10 | 200 / 0 / 0 | 2 / 4 | 0 | 200 / 200 |
| commerce/guard/iron | 筑基 3 期 10 层 | 无 | 0 / 200 / 0 | 6 / 7 | 0 | 0 / 200 |
| commerce/guard/iron | 筑基 3 期 10 层 | qi +5 | 156 / 44 / 0 | 5 / 7 | 1 | 200 / 200 |
| commerce/guard/iron | 筑基 3 期 10 层 | foundation +0 | 175 / 25 / 0 | 5 / 7 | 3 | 200 / 200 |
| commerce/guard/iron | 筑基 3 期 10 层 | foundation +5 | 196 / 4 / 0 | 4 / 7 | 0 | 200 / 200 |
| commerce/guard/iron | 筑基 3 期 10 层 | foundation +10 | 200 / 0 / 0 | 2 / 5 | 0 | 200 / 200 |
| commerce/guard/copper | 金丹 5 期 10 层 | 无 | 88 / 112 / 0 | 10 / 13 | 0 | 200 / 200 |
| commerce/guard/copper | 金丹 5 期 10 层 | foundation +5 | 200 / 0 / 0 | 2 / 4 | 0 | 200 / 200 |
| commerce/guard/copper | 金丹 5 期 10 层 | jindan +0 | 200 / 0 / 0 | 2 / 4 | 0 | 200 / 200 |
| commerce/guard/copper | 金丹 5 期 10 层 | jindan +5 | 200 / 0 / 0 | 2 / 3 | 0 | 200 / 200 |
| commerce/guard/copper | 金丹 5 期 10 层 | jindan +10 | 200 / 0 / 0 | 2 / 3 | 0 | 200 / 200 |
| commerce/guard/silver | 元婴 5 期 10 层 | 无 | 0 / 200 / 0 | 8 / 9 | 0 | 200 / 200 |
| commerce/guard/silver | 元婴 5 期 10 层 | jindan +5 | 177 / 23 / 0 | 5 / 8 | 0 | 200 / 200 |
| commerce/guard/silver | 元婴 5 期 10 层 | yuanying +0 | 189 / 11 / 0 | 2 / 6 | 0 | 200 / 200 |
| commerce/guard/silver | 元婴 5 期 10 层 | yuanying +5 | 192 / 8 / 0 | 2 / 6 | 0 | 200 / 200 |
| commerce/guard/silver | 元婴 5 期 10 层 | yuanying +10 | 196 / 4 / 0 | 2 / 6 | 0 | 200 / 200 |
| commerce/guard/wood | 练气 3 期 10 层 | qi +5 | 200 / 0 / 0 | 2 / 4 | 0 | 200 / 200 |
| commerce/guard/wood | 筑基 1 期 1 层 | qi +5 | 200 / 0 / 0 | 2 / 3 | 0 | 200 / 200 |

实际业务入口使用首粒固定种子，四甲人逐层解锁，重放同层被拒；青石林 Boss 发放 150 灵石与旧配置装备，最终宝箱重复领取被拒；问鼎碑、宗门禁地、论剑首胜的进度／奖励幂等通过。
- `commerce/guard/wood` 胜利，2 回合。
- `commerce/guard/iron` 胜利，4 回合。
- `commerce/guard/copper` 胜利，2 回合。
- `commerce/guard/silver` 胜利，2 回合。
- `map/qingshilin/boss/boss` 胜利，3 回合。
- `trial/tower/floor/1` 胜利，3 回合。
- `trial/forbidden/floor/1` 胜利，1 回合。
- `trial/arena/qingyun` 胜利，1 回合。

凡人裸装对锻体木人全负，木人本身是演武入口，教学晋升条件不依赖打赢木人。后期守阁数据包含可实际取得的断岳斩，裸装默认招式组反映配招基线。测试覆盖当前关键路径，PvE、技能性价比与装备经济的整体平衡仍待专项验收。

复现命令在仓库根目录执行。

```sh
pnpm --filter server exec tsx ../../scripts/attribute-v1/battle-audit.ts > /tmp/attribute-v1-battles.json
```

JSON 包含各组实际玩家与敌方 11 属性、装备 ID 和强化、学会与装配的技能及等级、其他来源、每场胜负与剩余气血／神识。

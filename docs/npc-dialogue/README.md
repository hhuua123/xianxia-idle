# NPC 底部对话界面

2026-12-08。宗门 NPC 会面采用 RPG 底部对白布局，延续现有宣纸底、墨色字、青玉强调色与细金边。

## 布局与交互

- 桌面：底部横向对白框，左侧立绘头像略高于框沿；姓名、身份与对白居右。选项沿对白框右上方纵向排列，保留宗门场景作为会面背景。
- 手机：头像缩小，姓名与身份同行；对白占满下方宽度；选项在框上方排为双列。长对白可单独滚动，较矮窗口的选项区也可滚动。
- 初始显示人物日常对白，交谈切换日常、师门和场所话题；人物小记显示现有 NPC 介绍。直接复用现有人像，不新增人物设定或经济奖励。
- 送礼、商店和拜师考核进入现有事务面板；“返回会面”继续底部对话。前往建筑服务保持原有跳转。
- 原生模态对话框隔离背景焦点；支持 Esc、离开按钮和点击空白区域关闭。关闭后恢复原“与其交流”按钮焦点；长对白可用键盘聚焦滚动；尊重减少动态效果设置。

## 验证

`pnpm --filter @xianxia/web typecheck`；`PLAYWRIGHT_CHANNEL=chrome pnpm --filter @xianxia/web test:browser npcDialogue.spec.ts sectNpcDialog.spec.ts sectShopLayout.spec.ts`。

浏览器使用隔离端口和测试存档，覆盖 375px / 1280px 明暗主题、只读交谈、人物小记、商店往返、真实赠礼、关闭后焦点恢复和炼器商店遮挡回归。日常入口保持 `http://localhost:5190`。

本次结果：类型检查通过；浏览器 17/17；Web 单元测试 271/271；独立审核 PASS（限定本次对话界面范围，审核者查看源码、截图和执行日志，未独立重跑浏览器）。

## 画面证据

![桌面明色](evidence/dialogue-1280-false.png)
![手机明色](evidence/dialogue-375-false.png)
![桌面深色](evidence/dialogue-1280-true.png)
![手机深色](evidence/dialogue-375-true.png)

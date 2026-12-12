# 剧情模式 V1

通用的剧情对白画面：全屏场景、左中右三位立绘（说话者高亮）、底部对白框（逐字显示）、选项分支、自动 / 静音 / 跳过。静音默认关闭，偏好保存在本机，后续背景音乐可订阅 useAudioSettings 的 muted 状态。
第一版剧情只决定走向与完成记录，**不发奖励、不改数值**；完成记录由服务端结算写入存档。

## 写一段新剧情

1. 在 `packages/shared/config/story/` 新建 `<id>.json`（格式见下，参考 `prologue.json`）。
2. 在 `packages/shared/engine/story.ts` 的 `STORY_SCRIPTS` 列表里加上它。
3. 运行 `pnpm --filter @xianxia/shared test -- story`：加载时会逐条检查引用、跳转与结局可达性，写错直接报出第几步。
4. 本地预览：`http://localhost:5190/?story=<id>`（预览不写完成记录）。

## 剧本格式

```jsonc
{
  "id": "prologue",                 // 小写字母开头，字母数字下划线
  "title": "序章 · 青石问道",
  "endings": { "humble": "拱手问道" },          // 每个结局都必须可达
  "scenes": { "dawn": { "name": "青石林外 · 拂晓", "image": "/assets/...webp", "portraitImage": "/assets/...webp" } },
  "characters": { "elder": { "name": "玄霄老人", "title": "青石林守林人", "portraits": { "default": "/assets/npc/...webp" } } },
  "steps": [ ... ]
}
```

| 步骤 | 写法 | 说明 |
| --- | --- | --- |
| 切场景 | `{ "t": "scene", "scene": "dawn" }` | 背景淡入切换；`portraitImage` 用于手机竖屏 |
| 登场 | `{ "t": "show", "slot": "left", "character": "elder", "expression": "angry" }` | slot：left / center / right；expression 缺省 default |
| 退场 | `{ "t": "hide", "slot": "left" }` | |
| 台词 | `{ "t": "say", "who": "elder", "text": "……" }` | `who: "player"` 为玩家自己，显示头像与 道号#编号 |
| 旁白 | `{ "t": "narrate", "text": "……" }` | 无名字，居中弱化 |
| 选项 | `{ "t": "choice", "options": [{ "text": "…", "goto": "label_id" }] }` | 2–4 项，可按 1–4 键选择 |
| 标签 | `{ "t": "label", "id": "ask" }` | 选项与跳转的目标 |
| 跳转 | `{ "t": "goto", "label": "ask" }` | |
| 结束 | `{ "t": "end", "ending": "humble" }` | 结局 id 必须在 `endings` 中声明 |

台词与选项中的 `{道号}` 会替换成玩家道号。立绘第一版沿用 `/assets/npc/` 半身像，加框展示；以后换全身立绘只需改路径。

## 触发

- 注册后尚未创角时，`AccountGate` 用 `StoryScene` 播放 `apps/web/src/components/story/opening.json`。苏若竹问名后进入创角。此时没有角色存档，刷新会从楔子重新开始。
- 创角后，未完成序章且可以测灵的玩家自动播放 `prologue`。剧情解释开局自带的三门功法和天机系统的来历。两条分支都打开灵根页，由玩家点击「免费测灵根」。预览模式不跳转。
- 其他功能调用 `playStory('<id>')`（`apps/web/src/services/storyDirector.ts`）排队播放；播完自动发送 `{ kind: 'story', command: { type: 'complete', storyId, endingId } }`。
- 服务端只接受已声明的剧情与结局；同一剧情重看会覆盖为最新结局。

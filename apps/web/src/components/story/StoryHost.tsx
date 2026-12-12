import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { getStoryScript, isStoryCompleted, spiritRootTestBlocker } from '@xianxia/shared';
import { syncClient } from '../../services/syncClient';
import { playStory, storyDirector } from '../../services/storyDirector';
import { useGameStore } from '../../stores/gameStore';
import { StoryScene } from './StoryScene';

/** 进入游戏后自动播放的开局剧情。 */
export const PROLOGUE_STORY_ID = 'prologue';

/**
 * 剧情宿主：挂在游戏内（已登录且已创角），负责
 * - 首次进入时自动播放序章；
 * - `?story=<id>` 预览任意剧情（不写完成记录）；
 * - 播完把结局交给服务端记录。
 */
export function StoryHost() {
  const view = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const request = useSyncExternalStore(storyDirector.subscribe, storyDirector.current);
  const player = useGameStore((s) => s.player);
  const ready = useGameStore((s) => s.clockAtMs > 0);
  const setTab = useGameStore((s) => s.setActiveTab);
  const completeStory = useGameStore((s) => s.completeStory);
  // 本次会话已播完的（账号|剧情），避免服务端回执到达前重复弹出。
  // 只在播完时记，排队去重交给 playStory：开发模式 StrictMode 会把 effect 跑两遍并中途清队列。
  const played = useRef(new Set<string>());
  const account = view.username;

  useEffect(() => () => storyDirector.clear(), []);
  useEffect(() => { storyDirector.clear(); }, [account]);

  useEffect(() => {
    if (!ready || !view.profile) return;
    const preview = new URLSearchParams(location.search).get('story');
    if (preview && getStoryScript(preview) && !played.current.has(`preview|${preview}`)) {
      playStory(preview, { record: false });
      return;
    }
    const key = `${account}|${PROLOGUE_STORY_ID}`;
    if (spiritRootTestBlocker(player) || isStoryCompleted(player, PROLOGUE_STORY_ID) || played.current.has(key)) return;
    playStory(PROLOGUE_STORY_ID);
  }, [ready, view.profile, player, account]);

  const script = request ? getStoryScript(request.storyId) : undefined;
  const onFinish = useCallback((endingId: string) => {
    if (!request) return;
    played.current.add(`${request.record ? account : 'preview'}|${request.storyId}`);
    if (request.record) {
      completeStory(request.storyId, endingId);
      if (request.storyId === 'tianchuan') void syncClient.syncNow();
      if (request.storyId === PROLOGUE_STORY_ID && !spiritRootTestBlocker(player)) setTab('roots');
    }
    storyDirector.finish();
  }, [request, completeStory, account, player, setTab]);

  if (!request || !script || !view.profile) return null;
  return <StoryScene key={`${account}|${request.storyId}`} script={script} profile={view.profile} onFinish={onFinish} />;
}

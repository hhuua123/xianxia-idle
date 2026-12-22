import { startBackgroundMusic } from './music/backgroundMusic';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { clearLegacyLocalSaves } from './services/legacyCleanup';
import { lockGameViewport } from './services/gameViewport';

document.addEventListener('keydown', event => {
  if (event.key === 'Tab' || event.key.startsWith('Arrow')) document.documentElement.dataset.keyboard = '';
}, true);
document.addEventListener('pointerdown', () => { delete document.documentElement.dataset.keyboard; }, true);

// 纯云端版本：首次启动清掉旧的本地单机存档。
const artifactPreview=import.meta.env.DEV && new URLSearchParams(location.search).get('artifactPreview')==='1';
if(!artifactPreview)clearLegacyLocalSaves();

// Art rehearsal remains explicit; normal entry opens the genuine game.
// The game itself is imported eagerly: a lazy root waits on React's timer-throttled
// Suspense reveal, which never fires under a paused clock and delays first paint.
const query = new URLSearchParams(location.search);
const preview = query.get('tribulationPreview') === '1' ||
  (import.meta.env.VITE_TRIBULATION_PREVIEW === '1' && query.get('game') !== '1');
const TribulationPreview = lazy(() => import('./preview/TribulationPreview'));
const battlePreview = query.get('battlePreview') === '1';
const ArtifactPreview=import.meta.env.DEV ? lazy(()=>import('./preview/ArtifactPreview')):null;
const SecretRealmsPreview = lazy(() => import('./preview/SecretRealmsPreview'));
const SumeruPreview = lazy(() => import('./preview/SumeruPreview'));
const FishingPreview = lazy(() => import('./preview/FishingPreview'));
const BattlePreview = lazy(() => import('./preview/BattlePreview'));
if (!artifactPreview && !preview && !battlePreview && !query.has('secretRealmsPreview') && !query.has('sumeruPreview') && !query.has('fishingPreview')) {
  const unlock = lockGameViewport();
  if (import.meta.hot) import.meta.hot.dispose(unlock);
}
const stopMusic = startBackgroundMusic();
if (import.meta.hot && stopMusic) import.meta.hot.dispose(stopMusic);

createRoot(document.getElementById('root')!).render(
  <StrictMode>{artifactPreview && ArtifactPreview ? <Suspense fallback={<div/>}><ArtifactPreview/></Suspense> : query.has('secretRealmsPreview')
    ? <Suspense fallback={<div />}><SecretRealmsPreview /></Suspense>
    : query.has('fishingPreview')
    ? <Suspense fallback={<div />}><FishingPreview /></Suspense>
    : query.has('sumeruPreview')
    ? <Suspense fallback={<div />}><SumeruPreview /></Suspense>
    : battlePreview
    ? <Suspense fallback={<div style={{background:'#202a29',height:'100dvh'}} />}><BattlePreview /></Suspense>
    : preview
    ? <Suspense fallback={<div style={{background:'#202a29',height:'100dvh'}} />}><TribulationPreview /></Suspense>
    : <App />}</StrictMode>,
);

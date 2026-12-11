import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { clearLegacyLocalSaves } from './services/legacyCleanup';

// 纯云端版本：首次启动清掉旧的本地单机存档。
clearLegacyLocalSaves();

// Art rehearsal remains explicit; normal entry opens the genuine game.
// The game itself is imported eagerly: a lazy root waits on React's timer-throttled
// Suspense reveal, which never fires under a paused clock and delays first paint.
const query = new URLSearchParams(location.search);
const preview = query.get('tribulationPreview') === '1' ||
  (import.meta.env.VITE_TRIBULATION_PREVIEW === '1' && query.get('game') !== '1');
const TribulationPreview = lazy(() => import('./preview/TribulationPreview'));
const battlePreview = query.get('battlePreview') === '1';
const SecretRealmsPreview = lazy(() => import('./preview/SecretRealmsPreview'));
const SumeruPreview = lazy(() => import('./preview/SumeruPreview'));
const BattlePreview = lazy(() => import('./preview/BattlePreview'));
createRoot(document.getElementById('root')!).render(
  <StrictMode>{query.has('secretRealmsPreview')
    ? <Suspense fallback={<div />}><SecretRealmsPreview /></Suspense>
    : query.has('sumeruPreview')
    ? <Suspense fallback={<div />}><SumeruPreview /></Suspense>
    : battlePreview
    ? <Suspense fallback={<div style={{background:'#202a29',height:'100dvh'}} />}><BattlePreview /></Suspense>
    : preview
    ? <Suspense fallback={<div style={{background:'#202a29',height:'100dvh'}} />}><TribulationPreview /></Suspense>
    : <App />}</StrictMode>,
);

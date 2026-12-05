import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Art rehearsal remains explicit; normal entry opens the genuine game.
// The game itself is imported eagerly: a lazy root waits on React's timer-throttled
// Suspense reveal, which never fires under a paused clock and delays first paint.
const query = new URLSearchParams(location.search);
const preview = query.get('tribulationPreview') === '1' ||
  (import.meta.env.VITE_TRIBULATION_PREVIEW === '1' && query.get('game') !== '1');
const TribulationPreview = lazy(() => import('./preview/TribulationPreview'));
createRoot(document.getElementById('root')!).render(
  <StrictMode>{preview
    ? <Suspense fallback={<div style={{background:'#202a29',height:'100dvh'}} />}><TribulationPreview /></Suspense>
    : <App />}</StrictMode>,
);

import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

// Art rehearsal remains explicit; normal entry opens the genuine game.
const query = new URLSearchParams(location.search);
const preview = query.get('tribulationPreview') === '1' ||
  (import.meta.env.VITE_TRIBULATION_PREVIEW === '1' && query.get('game') !== '1');
const Entry = lazy(preview ? () => import('./preview/TribulationPreview') : () => import('./App'));
createRoot(document.getElementById('root')!).render(
  <StrictMode><Suspense fallback={<div style={{background:'#202a29',height:'100dvh'}} />}><Entry /></Suspense></StrictMode>,
);

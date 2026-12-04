import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

// This branch opens the isolated art rehearsal in development. Production keeps
// the real game unless an explicit preview build is requested. No save/sync boot
// occurs in preview; ?game=1 opens the full game and its genuine ceremony flow.
const preview = (import.meta.env.DEV || import.meta.env.VITE_TRIBULATION_PREVIEW === '1') &&
  new URLSearchParams(location.search).get('game') !== '1';
const Entry = lazy(preview ? () => import('./preview/TribulationPreview') : () => import('./App'));
createRoot(document.getElementById('root')!).render(
  <StrictMode><Suspense fallback={<div style={{background:'#202a29',height:'100dvh'}} />}><Entry /></Suspense></StrictMode>,
);

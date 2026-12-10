import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import MaterialGallery from './MaterialGallery';
import './materials.css';

// This entry deliberately imports no game state, persistence, or API clients.
if (import.meta.hot) {
  import.meta.hot.on('material-catalog:changed', () => window.location.reload());
}
createRoot(document.getElementById('root')!).render(<StrictMode><MaterialGallery /></StrictMode>);

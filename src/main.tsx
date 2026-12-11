import { createRoot } from 'react-dom/client';
import { App } from './App';
import { restoreVideoCache } from './features/feed/videoCache';
import { mountAudioDebug } from './features/feed/audioDebug';
import './styles.css';

mountAudioDebug();
void restoreVideoCache().then(() => createRoot(document.getElementById('root')!).render(<App />));

// Metadata saves refresh the portfolio without reloading the separate admin page.
if (import.meta.hot) {
  const refreshPortfolio = () => window.location.reload();
  import.meta.hot.on('portfolio:updated', refreshPortfolio);
  import.meta.hot.dispose(() => import.meta.hot?.off('portfolio:updated', refreshPortfolio));
}

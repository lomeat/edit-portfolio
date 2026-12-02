import { createRoot } from 'react-dom/client';
import { App } from './App';
import { restoreVideoCache } from './features/feed/videoCache';
import { mountAudioDebug } from './features/feed/audioDebug';
import './styles.css';

mountAudioDebug();
void restoreVideoCache().then(() => createRoot(document.getElementById('root')!).render(<App />));

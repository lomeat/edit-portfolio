import { useState } from 'react';
import { reels } from './data/reels';
import { startWithReel } from './data/reel-links.mjs';
import { ReelsFeed } from './features/feed/ReelsFeed';

export function App() {
  const [feed] = useState(() => startWithReel(reels, window.location.href));
  return <ReelsFeed reels={feed} />;
}

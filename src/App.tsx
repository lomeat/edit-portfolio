import { reels } from './data/reels';
import { startWithReel } from './data/reel-links.mjs';
import { ReelsFeed, mediaWindow } from './features/feed/ReelsFeed';

const feed = startWithReel(reels, window.location.href);
export const initialSources = mediaWindow(feed, 0);

export function App() {
  return <ReelsFeed reels={feed} />;
}

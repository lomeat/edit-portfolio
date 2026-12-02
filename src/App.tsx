import { reels } from './data/reels';
import { ReelsFeed } from './features/feed/ReelsFeed';

export function App() {
  return <ReelsFeed reels={reels} />;
}

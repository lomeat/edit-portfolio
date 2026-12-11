import manifest from '../../../public/videos/web/manifest.json';

const videoVersions: Record<string, string | undefined> = Object.fromEntries(
  manifest.videos.map(video => [video.src, video.outputSha256]),
);

const STORE = 'videos';
type Entry = { source: string; version: string; blob: Blob };

const blobs = new Map<string, Blob>();
const urls = new Map<string, string>();
const downloading = new Map<string, AbortController>();
const failed = new Set<string>();
const listeners = new Set<() => void>();
let database: IDBDatabase | undefined;
let queue: readonly string[] = [];

export async function restoreVideoCache() {
  try {
    database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('reels-portfolio', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'source' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Video cache is blocked'));
    });
    const entries = await new Promise<Entry[]>((resolve, reject) => {
      const request = database!.transaction(STORE).objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    for (const { source, version, blob } of entries) {
      const current = version === videoVersions[source] ||
        (version === source && Object.keys(videoVersions).some(video => audioPath(video) === source));
      if (current && blob.size) blobs.set(source, blob);
    }
  } catch {
    // Streaming is still available when browser storage is disabled.
  }
}

function networkUrl(source: string) {
  const version = videoVersions[source];
  return version ? `${source}?v=${version}` : source;
}

function audioPath(source: string) {
  const hash = videoVersions[source];
  return hash ? source.replace(/\.mp4$/i, `.${hash.slice(0, 12)}.m4a`) : undefined;
}

export async function readAudio(source: string) {
  const path = audioPath(source);
  if (!path) throw new Error('Missing audio track');
  const stored = blobs.get(path);
  if (stored) return stored.arrayBuffer();
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Audio HTTP ${response.status}`);
  const blob = await response.blob();
  blobs.set(path, blob);
  if (database) {
    try { database.transaction(STORE, 'readwrite').objectStore(STORE).put({ source: path, version: path, blob }); }
    catch { /* Playback is independent of persistent storage. */ }
  }
  return blob.arrayBuffer();
}

export function videoUrl(source: string) {
  const blob = blobs.get(source);
  if (!blob) return networkUrl(source);
  let url = urls.get(source);
  if (!url) {
    url = URL.createObjectURL(blob);
    urls.set(source, url);
  }
  return url;
}

async function download(source: string, version: string) {
  const controller = new AbortController();
  downloading.set(source, controller);
  try {
    const response = await fetch(networkUrl(source), { signal: controller.signal });
    if (response.status !== 200) throw new Error('Expected a complete video');
    const blob = await response.blob();
    if (!blob.size || !blob.type.startsWith('video/')) throw new Error('Invalid video response');
    blobs.set(source, blob);
    for (const listener of listeners) listener();
    if (database) {
      await new Promise<void>((resolve, reject) => {
        const transaction = database!.transaction(STORE, 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        transaction.objectStore(STORE).put({ source, version, blob } satisfies Entry);
      });
    }
  } catch {
    if (!controller.signal.aborted) failed.add(source);
  } finally {
    if (downloading.get(source) === controller) downloading.delete(source);
    fillQueue();
  }
}

function fillQueue() {
  for (const [index, source] of queue.entries()) {
    const version = videoVersions[source];
    if (!version || blobs.has(source) || downloading.has(source) || failed.has(source)) continue;
    if (downloading.size >= (index < 2 ? 3 : 2)) break;
    void download(source, version);
  }
}

export function cacheVideos(sources: readonly string[]) {
  queue = sources;
  failed.delete(sources[0]);
  failed.delete(sources[1]);
  const priority = sources.slice(0, 3);
  const needed = sources.slice(0, 2).filter(source => !blobs.has(source) && !downloading.has(source)).length;
  for (const [source, controller] of downloading) {
    if (downloading.size + needed <= 3) break;
    if (priority.includes(source) || blobs.has(source)) continue;
    downloading.delete(source);
    controller.abort();
  }
  fillQueue();
}

export function subscribeVideoCache(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

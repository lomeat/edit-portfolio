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
const lookups = new Map<string, Promise<Blob | undefined>>();
const audioRequests = new Map<string, Promise<Blob>>();
let database: IDBDatabase | undefined;
let queue: readonly string[] = [];
let attached = new Set<string>();

function networkUrl(source: string) {
  const version = videoVersions[source];
  return version ? `${source}?v=${version}` : source;
}

function audioPath(source: string) {
  const hash = videoVersions[source];
  return hash ? source.replace(/\.mp4$/i, `.${hash.slice(0, 12)}.m4a`) : undefined;
}

async function lookup(source: string, version: string) {
  if (!database) return;
  try {
    const entry = await new Promise<Entry | undefined>((resolve, reject) => {
      const request = database!.transaction(STORE).objectStore(STORE).get(source);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (entry?.version === version && entry.blob.size) return entry.blob;
  } catch {
    // Network playback remains available if IndexedDB is disabled.
  }
}

function persist(entry: Entry) {
  try { database?.transaction(STORE, 'readwrite').objectStore(STORE).put(entry); }
  catch { /* A closed or full database must not interrupt playback. */ }
}

function restoreOne(source: string) {
  const version = videoVersions[source];
  if (!version) return;
  let task = lookups.get(source);
  if (!task) {
    task = lookup(source, version);
    lookups.set(source, task);
    void task.then(blob => {
      if (blob && lookups.get(source) === task) blobs.set(source, blob);
    });
  }
  return task;
}

export async function restoreVideoCache(initialSources: readonly string[]) {
  queue = [...new Set(initialSources)].slice(0, 4);
  try {
    database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('reels-portfolio', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'source' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Video cache is blocked'));
    });
    // Start the neighboring lookups too, but only wait for the first video.
    await queue.map(restoreOne)[0];
  } catch {
    // Streaming is still available when browser storage is disabled.
  }
}

async function loadAudio(path: string) {
  const stored = await lookup(path, path);
  if (stored) return stored;
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Audio HTTP ${response.status}`);
  const blob = await response.blob();
  persist({ source: path, version: path, blob });
  return blob;
}

export async function readAudio(source: string) {
  const path = audioPath(source);
  if (!path) throw new Error('Missing audio track');
  let task = audioRequests.get(path);
  if (!task) {
    task = loadAudio(path);
    audioRequests.set(path, task);
    const release = () => audioRequests.delete(path);
    void task.then(release, release);
  }
  return (await task).arrayBuffer();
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

function trimCache() {
  for (const source of lookups.keys()) {
    if (attached.has(source) || queue.includes(source)) continue;
    lookups.delete(source);
    blobs.delete(source);
    failed.delete(source);
    const url = urls.get(source);
    if (url) URL.revokeObjectURL(url);
    urls.delete(source);
  }
}

// The prefetch window moves at the halfway point of a swipe, before React
// commits the new slots. Never revoke a URL still in use during that gap.
export function retainVideoUrls(sources: readonly string[]) {
  attached = new Set(sources);
  trimCache();
}

async function download(source: string, version: string) {
  const controller = new AbortController();
  downloading.set(source, controller);
  try {
    if (await restoreOne(source) || controller.signal.aborted) return;
    const response = await fetch(networkUrl(source), { signal: controller.signal, priority: 'low' });
    if (response.status !== 200) throw new Error('Expected a complete video');
    const blob = await response.blob();
    if (controller.signal.aborted) return;
    if (!blob.size || !blob.type.startsWith('video/')) throw new Error('Invalid video response');
    blobs.set(source, blob);
    persist({ source, version, blob });
  } catch {
    if (!controller.signal.aborted) failed.add(source);
  } finally {
    if (downloading.get(source) === controller) downloading.delete(source);
    fillQueue();
  }
}

function fillQueue() {
  for (const source of queue) {
    if (downloading.size >= 2) break;
    const version = videoVersions[source];
    if (!version || blobs.has(source) || downloading.has(source) || failed.has(source)) continue;
    void download(source, version);
  }
}

export function cacheVideos(sources: readonly string[]) {
  // The active video already streams through its video element. Reserve both
  // background requests for the next two works before caching the current one.
  const [current, ...neighbors] = [...new Set(sources)].slice(0, 4);
  queue = current ? [...neighbors.slice(0, 2), current, ...neighbors.slice(2)] : [];
  for (const [source, controller] of downloading) {
    if (queue.includes(source)) continue;
    downloading.delete(source);
    controller.abort();
  }
  trimCache();
  for (const source of queue) void restoreOne(source);
  fillQueue();
}

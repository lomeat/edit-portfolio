import { audioTrace } from './audioDebug';
import { readAudio } from './videoCache';

function canStart(video: HTMLVideoElement, audio: AudioContext) {
  // WebKit can resolve play() and emit playing while the media clock is still at zero.
  return audio.state === 'running' && !video.paused && !video.seeking && video.readyState >= 3 && video.currentTime > 0;
}

function setAudioSessionType(type: 'auto' | 'playback') {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== type) session.type = type;
  } catch (error) {
    audioTrace('audio-session-error', error instanceof Error ? error.name : 'unknown');
  }
}

export function createFeedAudio() {
  let context: AudioContext | undefined;
  let enabled = false;
  let enableRequest = 0;
  const pending = new Map<string, Promise<ArrayBuffer>>();
  const buffers = new Map<string, Promise<AudioBuffer>>();
  let playing: {
    node: AudioBufferSourceNode;
    video: HTMLVideoElement;
    offset: number;
    started: number;
    drift?: { audioTime: number; mediaTime: number };
  } | undefined;
  let selection = 0;
  let heardUntil = 0;

  function audioPosition() {
    if (!playing || !context) return 0;
    const elapsed = Math.max(0, context.currentTime - playing.started);
    return (playing.offset + elapsed) % playing.node.buffer!.duration;
  }

  function prepare(source: string) {
    let task = pending.get(source);
    if (!task) {
      task = readAudio(source);
      pending.set(source, task);
      void task.catch(() => { if (pending.get(source) === task) pending.delete(source); });
    }
    return task;
  }

  function decode(source: string, audio: AudioContext) {
    let task = buffers.get(source);
    if (!task) {
      task = prepare(source).then(bytes => {
        if (buffers.get(source) !== task) throw new Error('Audio left the preload window');
        pending.delete(source);
        return audio.decodeAudioData(bytes);
      });
      buffers.set(source, task);
      void task.catch(() => { if (buffers.get(source) === task) buffers.delete(source); });
    }
    return task;
  }

  function stop() {
    heardUntil = 0;
    selection++;
    if (!playing) return;
    playing.node.stop();
    playing.node.disconnect();
    playing = undefined;
  }

  return {
    prepare(sources: readonly string[]) {
      for (const key of pending.keys()) if (!sources.includes(key)) pending.delete(key);
      for (const key of buffers.keys()) if (!sources.includes(key)) buffers.delete(key);
      for (const source of sources) {
        if (buffers.has(source)) continue;
        void (context && enabled ? decode(source, context) : prepare(source)).catch(() => {});
      }
    },
    async enable(value: boolean) {
      const request = ++enableRequest;
      enabled = value;
      if (!enabled) {
        stop();
        setAudioSessionType('auto');
        return;
      }
      setAudioSessionType('playback');
      try {
        context ??= new AudioContext();
        await context.resume();
      } catch (error) {
        if (request !== enableRequest) return;
        enabled = false;
        stop();
        setAudioSessionType('auto');
        throw error;
      }
    },
    stop,
    buffering() {
      const heard = playing ? audioPosition() : heardUntil;
      stop();
      heardUntil = heard;
    },
    async sync(source: string, video: HTMLVideoElement) {
      const audio = context;
      if (!enabled || !audio || !canStart(video, audio)) return;
      if (playing?.video === video) {
        const duration = playing.node.buffer!.duration;
        if (audio.currentTime < playing.started) return;
        const expected = audioPosition();
        const distance = Math.abs(expected - (video.currentTime % duration));
        if (Math.min(distance, duration - distance) < .20) {
          playing.drift = undefined;
          return;
        }
        // A single stale timeupdate during startup must not replay the opening syllables.
        playing.drift ??= { audioTime: audio.currentTime, mediaTime: video.currentTime };
        if (audio.currentTime - playing.drift.audioTime < .12 || video.currentTime === playing.drift.mediaTime) return;
      }
      const token = selection;
      try {
        const buffer = await decode(source, audio);
        if (token !== selection || !canStart(video, audio)) return;
        // If Web Audio ran ahead during a stall, do not replay words already heard.
        // Schedule the continuation for when video catches up. Ignore loop seams.
        const position = video.currentTime % buffer.duration;
        const heard = playing?.video === video ? audioPosition() : heardUntil;
        const lead = heard - position;
        const delay = lead > 0 && lead < Math.min(2, buffer.duration / 2) ? lead : 0;
        stop();
        const node = audio.createBufferSource();
        node.buffer = buffer;
        node.loop = video.loop;
        node.connect(audio.destination);
        const offset = position + delay;
        const started = audio.currentTime + delay;
        node.start(started, offset);
        playing = { node, video, offset, started };
        audioTrace('audio-start', `t=${offset.toFixed(3)} delay=${Math.round(delay * 1000)}ms`);
      } catch (error) {
        audioTrace('audio-error', error instanceof Error ? error.name : 'unknown');
      }
    },
  };
}

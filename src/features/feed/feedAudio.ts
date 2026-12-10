import { audioTrace } from './audioDebug';
import { readAudio } from './videoCache';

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
  let playing: { node: AudioBufferSourceNode; video: HTMLVideoElement; offset: number; started: number } | undefined;
  let selection = 0;

  function prepare(source: string) {
    let task = pending.get(source);
    if (!task) {
      task = readAudio(source);
      pending.set(source, task);
      void task.catch(() => pending.delete(source));
    }
    return task;
  }

  function decode(source: string, audio: AudioContext) {
    let task = buffers.get(source);
    if (!task) {
      task = prepare(source).then(bytes => audio.decodeAudioData(bytes.slice(0)));
      buffers.set(source, task);
      void task.catch(() => buffers.delete(source));
    }
    return task;
  }

  function stop() {
    selection++;
    if (!playing) return;
    playing.node.stop();
    playing.node.disconnect();
    playing = undefined;
  }

  return {
    prepare(sources: readonly string[]) {
      for (const source of sources) {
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
    async sync(source: string, video: HTMLVideoElement) {
      const audio = context;
      if (!enabled || !audio || audio.state !== 'running' || video.paused || video.seeking || video.readyState < 3) return;
      if (playing?.video === video) {
        const duration = playing.node.buffer!.duration;
        const expected = (playing.offset + audio.currentTime - playing.started) % duration;
        const distance = Math.abs(expected - (video.currentTime % duration));
        if (Math.min(distance, duration - distance) < .20) return;
      }
      const token = selection;
      try {
        const buffer = await decode(source, audio);
        if (token !== selection || video.paused || video.seeking || video.readyState < 3 || audio.state !== 'running') return;
        stop();
        const node = audio.createBufferSource();
        node.buffer = buffer;
        node.loop = video.loop;
        node.connect(audio.destination);
        const offset = video.currentTime % buffer.duration;
        const started = audio.currentTime;
        node.start(started, offset);
        playing = { node, video, offset, started };
        audioTrace('audio-start');
      } catch (error) {
        audioTrace('audio-error', error instanceof Error ? error.name : 'unknown');
      }
    },
  };
}

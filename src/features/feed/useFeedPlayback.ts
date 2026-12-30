import { useCallback, useEffect, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { audioDebugEnabled, audioTrace } from './audioDebug';
import { createPlaybackStart } from './playbackStart';
import { createFeedAudio } from './feedAudio';

const VIDEO_FAILED = 'Не удалось загрузить видео. Листай дальше';
const PLAY_BLOCKED = 'Нажми на видео, чтобы продолжить';

export function useFeedPlayback(initialSource: string | undefined, initialMedia: string | undefined) {
  const [muted, setMuted] = useState(true);
  const [prepareNeighbors, setPrepareNeighbors] = useState(false);
  const [notice, setNotice] = useState('');
  const [loading, showLoading] = useState(false);
  const loadingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Don't mount and remove the loading overlay during a short decoder warm-up.
  const setLoading = useCallback((pending: boolean) => {
    if (!pending) {
      clearTimeout(loadingTimer.current);
      loadingTimer.current = undefined;
      showLoading(false);
    } else if (loadingTimer.current === undefined) {
      loadingTimer.current = setTimeout(() => showLoading(true), 160);
    }
  }, []);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const activeSlot = useRef(0);
  const activeSource = useRef(initialSource);
  const mutedRef = useRef(true);
  const alive = useRef(true);
  const playVersion = useRef(0);
  const [audio] = useState(createFeedAudio);
  const [start] = useState(createPlaybackStart);
  const activeMedia = useRef(initialMedia);
  const audioWindow = useRef<readonly string[]>([]);
  const reading = useRef(false);
  const resumeAfterReading = useRef(false);

  const syncAudio = useCallback((video: HTMLVideoElement) => {
    if (start.isMoving(video) && !reading.current && !document.hidden && activeMedia.current) void audio.sync(activeMedia.current, video);
  }, [audio, start]);

  const watchStart = useCallback((video: HTMLVideoElement, timeUpdate = false) => {
    start.watch(video, () => {
      if (audioDebugEnabled) audioTrace('frame', `slot=${activeSlot.current} t=${video.currentTime.toFixed(3)}`);
      setLoading(false);
      setPrepareNeighbors(true);
      syncAudio(video);
    }, timeUpdate);
  }, [start, syncAudio, setLoading]);

  const prepareAudio = useCallback((sources: readonly string[]) => {
    audioWindow.current = sources;
    audio.prepare(sources);
  }, [audio]);

  const pauseExcept = useCallback((slot?: number) => {
    videos.current.forEach((video, index) => {
      if (video && index !== slot && !video.paused) video.pause();
    });
  }, []);

  const prepare = useCallback((slot: number) => {
    const video = videos.current[slot];
    if (!video) return;
    if (!video.hasAttribute('src')) flushSync(() => setPrepareNeighbors(true));
    // React owns src. Explicit load() discards the browser's pending range request.
    if (video.preload !== 'auto') video.preload = 'auto';
    if (video.currentTime !== 0) video.currentTime = 0;
  }, []);

  const activate = useCallback((slot: number, source: string, media?: string) => {
    const version = ++playVersion.current;
    audio.stop();
    if (media) activeMedia.current = media;
    activeSlot.current = slot;
    activeSource.current = source;
    const video = videos.current[slot];
    if (audioDebugEnabled && video) audioTrace('activate', `slot=${slot} ${mutedRef.current ? 'muted' : 'separate-sound'} ${source.startsWith('blob:') ? 'cache' : 'network'} ready=${video.readyState} seek=${video.seeking}`);
    pauseExcept(slot);
    if (!video || !alive.current) return;
    start.reset(video);
    if (!video.muted) video.muted = true;
    setNotice('');
    setLoading(false);
    if (reading.current || document.hidden) return;

    if (video.error) {
      setNotice(VIDEO_FAILED);
      setPrepareNeighbors(true);
      return;
    }

    setLoading(video.seeking || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
    const started = audioDebugEnabled ? performance.now() : 0;
    const request = video.play();
    if (audioDebugEnabled) audioTrace('play-call', `${Math.round(performance.now() - started)}ms`);
    request.then(() => {
      if (audioDebugEnabled && version === playVersion.current) audioTrace('play-ok', `${Math.round(performance.now() - started)}ms`);
      if (!alive.current || videos.current[slot] !== video || activeSlot.current !== slot || reading.current || document.hidden) {
        video.pause();
      } else if (version === playVersion.current) {
        watchStart(video);
      }
    }).catch((error: DOMException) => {
      if (!alive.current || version !== playVersion.current || error.name === 'AbortError') return;
      audioTrace('play-error', error.name);
      setLoading(false);
      start.reset();
      audio.stop();
      setNotice(video.error ? VIDEO_FAILED : PLAY_BLOCKED);
    });
  }, [audio, pauseExcept, start, watchStart, setLoading]);

  const resumeActive = useCallback(() => {
    const source = activeSource.current;
    if (reading.current || document.hidden || !source) return;
    activate(activeSlot.current, source);
    if (!mutedRef.current) {
      void audio.enable(true).then(() => {
        const active = videos.current[activeSlot.current];
        if (active) syncAudio(active);
      }).catch(() => {});
    }
  }, [activate, audio, syncAudio]);

  useEffect(() => {
    alive.current = true;
    if (initialSource) activate(0, initialSource);

    const onVisibilityChange = () => {
      if (document.hidden) {
        ++playVersion.current;
        start.reset();
        audio.stop();
        pauseExcept();
      } else if (reading.current) {
        resumeAfterReading.current = Boolean(activeSource.current);
      } else {
        resumeActive();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      alive.current = false;
      clearTimeout(loadingTimer.current);
      loadingTimer.current = undefined;
      ++playVersion.current;
      start.reset();
      audio.stop();
      pauseExcept();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activate, audio, initialSource, pauseExcept, resumeActive, start]);

  const toggleSound = useCallback(() => {
    const slot = activeSlot.current;
    const source = activeSource.current;
    if (reading.current || !source) return;
    const video = videos.current[slot];
    // A click after blocked autoplay starts playback with sound.
    const nextMuted = video?.paused ? false : !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);

    void audio.enable(!nextMuted).then(() => {
      if (mutedRef.current) return;
      audio.prepare(audioWindow.current);
      const active = videos.current[activeSlot.current];
      if (active) syncAudio(active);
    }).catch(error => {
      mutedRef.current = true;
      setMuted(true);
      audioTrace('audio-context-error', error.name);
      setNotice('Не удалось включить звук. Нажми ещё раз');
    });
    if (video?.paused) activate(slot, source);
    else setNotice('');
  }, [activate, audio, syncAudio]);

  const setReading = useCallback((open: boolean) => {
    if (reading.current === open) return;
    reading.current = open;
    if (open) {
      resumeAfterReading.current = videos.current[activeSlot.current]?.paused === false;
      ++playVersion.current;
      start.reset();
      audio.stop();
      pauseExcept();
    } else if (resumeAfterReading.current) {
      resumeAfterReading.current = false;
      resumeActive();
    }
  }, [audio, pauseExcept, resumeActive, start]);

  const videoEvents = (slot: number) => {
    const isActive = ({ currentTarget }: SyntheticEvent<HTMLVideoElement>) => (
      slot === activeSlot.current && currentTarget.getAttribute('src') === activeSource.current
    );
    return {
      onLoadedData(event: SyntheticEvent<HTMLVideoElement>) {
        if (isActive(event)) setPrepareNeighbors(true);
      },
      onWaiting(event: SyntheticEvent<HTMLVideoElement>) {
        const video = event.currentTarget;
        if (isActive(event) && !video.paused && video.readyState < 3 && !document.hidden) {
          if (audioDebugEnabled) audioTrace('waiting', `ready=${video.readyState}`);
          start.reset(video);
          audio.buffering();
          setLoading(true);
        }
      },
      onPlaying(event: SyntheticEvent<HTMLVideoElement>) {
        if (isActive(event)) watchStart(event.currentTarget);
      },
      onTimeUpdate(event: SyntheticEvent<HTMLVideoElement>) {
        if (!isActive(event)) return;
        const video = event.currentTarget;
        if (start.isMoving(video)) syncAudio(video);
        else watchStart(video, true);
      },
      onSeeking(event: SyntheticEvent<HTMLVideoElement>) {
        if (!isActive(event) || !event.currentTarget.seeking) return;
        start.reset(event.currentTarget);
        audio.stop();
      },
      onSeeked(event: SyntheticEvent<HTMLVideoElement>) {
        if (!isActive(event)) return;
        const video = event.currentTarget;
        if (!start.isMoving(video)) {
          start.reset(video);
          watchStart(video);
        }
      },
      onError(event: SyntheticEvent<HTMLVideoElement>) {
        if (!isActive(event)) return;
        setLoading(false);
        start.reset();
        audio.stop();
        setNotice(VIDEO_FAILED);
        setPrepareNeighbors(true);
      },
    };
  };

  return { videos, activeSlot, muted, prepareNeighbors, notice, loading, prepare, activate, toggleSound, prepareAudio, setReading, videoEvents };
}

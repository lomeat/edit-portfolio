import { useCallback, useEffect, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { audioDebugEnabled, audioTrace } from './audioDebug';
import { createFeedAudio } from './feedAudio';

const VIDEO_FAILED = 'Не удалось загрузить видео. Листай дальше';
const PLAY_BLOCKED = 'Нажми на видео, чтобы продолжить';

export function useFeedPlayback(initialSource: string | undefined, initialMedia: string | undefined) {
  const [muted, setMuted] = useState(true);
  const [prepareNeighbors, setPrepareNeighbors] = useState(false);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(Boolean(initialSource));
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const activeSlot = useRef(0);
  const activeSource = useRef(initialSource);
  const mutedRef = useRef(true);
  const alive = useRef(true);
  const playVersion = useRef(0);
  const [audio] = useState(createFeedAudio);
  const activeMedia = useRef(initialMedia);
  const audioWindow = useRef<readonly string[]>([]);
  const reading = useRef(false);
  const resumeAfterReading = useRef(false);

  const syncAudio = useCallback((video: HTMLVideoElement) => {
    if (!reading.current && !document.hidden && activeMedia.current) void audio.sync(activeMedia.current, video);
  }, [audio]);

  const prepareAudio = useCallback((sources: readonly string[]) => {
    audioWindow.current = sources;
    audio.prepare(sources);
  }, [audio]);

  const pauseExcept = useCallback((slot?: number) => {
    videos.current.forEach((video, index) => {
      if (video && index !== slot && !video.paused) video.pause();
    });
  }, []);

  const prepare = useCallback((slot: number, source: string, rewind = false) => {
    const video = videos.current[slot];
    if (!video) return;

    if (!video.hasAttribute('src')) {
      // Attach the React source before calling play, so React cannot reload it afterward.
      flushSync(() => setPrepareNeighbors(true));
    }

    if (video.getAttribute('src') !== source) {
      video.preload = 'auto';
      video.src = source;
      return;
    }

    if (video.preload !== 'auto') {
      video.preload = 'auto';
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA && video.paused && video.currentTime === 0 && !video.error) {
        video.load();
      }
    }
    if (rewind && video.currentTime !== 0) video.currentTime = 0;
  }, []);

  const activate = useCallback((slot: number, source: string, restart: boolean, media?: string) => {
    const version = ++playVersion.current;
    audio.stop();
    if (media) activeMedia.current = media;
    activeSlot.current = slot;
    activeSource.current = source;
    const video = videos.current[slot];
    if (audioDebugEnabled && video) audioTrace('activate', `slot=${slot} ${mutedRef.current ? 'muted' : 'separate-sound'} ${source.startsWith('blob:') ? 'cache' : 'network'} ready=${video.readyState} seek=${video.seeking}`);
    pauseExcept(slot);
    if (!video || !alive.current) return;
    prepare(slot, source, restart);
    video.muted = true;
    setNotice('');
    setLoading(false);
    if (reading.current || document.hidden) return;

    if (video.error) {
      setNotice(VIDEO_FAILED);
      setPrepareNeighbors(true);
      return;
    }

    setLoading(video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA);
    if (audioDebugEnabled && 'requestVideoFrameCallback' in video) {
      const callback = video.requestVideoFrameCallback(() => {
        if (playVersion.current === version) audioTrace('frame', `slot=${slot}`);
      });
      window.setTimeout(() => video.cancelVideoFrameCallback(callback), 1500);
    }
    const started = audioDebugEnabled ? performance.now() : 0;
    const request = video.play();
    if (audioDebugEnabled) audioTrace('play-call', `${Math.round(performance.now() - started)}ms`);
    request.then(() => {
      if (audioDebugEnabled && version === playVersion.current) audioTrace('play-ok', `${Math.round(performance.now() - started)}ms`);
      if (!alive.current || videos.current[slot] !== video || activeSlot.current !== slot || reading.current || document.hidden) {
        video.pause();
      } else if (version === playVersion.current) {
        syncAudio(video);
      }
    }).catch((error: DOMException) => {
      if (!alive.current || version !== playVersion.current || error.name === 'AbortError') return;
      audioTrace('play-error', error.name);
      setLoading(false);
      setNotice(video.error ? VIDEO_FAILED : PLAY_BLOCKED);
    });
  }, [audio, pauseExcept, prepare, syncAudio]);

  const resumeActive = useCallback(() => {
    const source = activeSource.current;
    if (reading.current || document.hidden || !source) return;
    activate(activeSlot.current, source, false);
    if (!mutedRef.current) {
      void audio.enable(true).then(() => {
        const active = videos.current[activeSlot.current];
        if (active) syncAudio(active);
      }).catch(() => {});
    }
  }, [activate, audio, syncAudio]);

  useEffect(() => {
    alive.current = true;
    if (initialSource) activate(0, initialSource, false);

    const onVisibilityChange = () => {
      if (document.hidden) {
        ++playVersion.current;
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
      ++playVersion.current;
      audio.stop();
      pauseExcept();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activate, audio, initialSource, pauseExcept, resumeActive]);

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
    if (video?.paused) activate(slot, source, false);
    else setNotice('');
  }, [activate, audio, syncAudio]);

  const setReading = useCallback((open: boolean) => {
    if (reading.current === open) return;
    reading.current = open;
    if (open) {
      resumeAfterReading.current = videos.current[activeSlot.current]?.paused === false;
      ++playVersion.current;
      audio.stop();
      pauseExcept();
    } else if (resumeAfterReading.current) {
      resumeAfterReading.current = false;
      resumeActive();
    }
  }, [audio, pauseExcept, resumeActive]);

  const videoEvents = (slot: number) => {
    const isActive = ({ currentTarget }: SyntheticEvent<HTMLVideoElement>) => (
      slot === activeSlot.current && currentTarget.getAttribute('src') === activeSource.current
    );
    return {
      onLoadedData(event: SyntheticEvent<HTMLVideoElement>) {
        if (!isActive(event)) return;
        setLoading(false);
        setPrepareNeighbors(true);
      },
      onWaiting(event: SyntheticEvent<HTMLVideoElement>) {
        if (isActive(event) && !event.currentTarget.paused && !document.hidden) {
          if (audioDebugEnabled) audioTrace('waiting', `ready=${event.currentTarget.readyState}`);
          audio.stop();
          setLoading(true);
        }
      },
      onPlaying(event: SyntheticEvent<HTMLVideoElement>) {
        if (isActive(event)) {
          setLoading(false);
          syncAudio(event.currentTarget);
        }
      },
      onTimeUpdate(event: SyntheticEvent<HTMLVideoElement>) {
        if (isActive(event)) syncAudio(event.currentTarget);
      },
      onSeeking(event: SyntheticEvent<HTMLVideoElement>) {
        if (isActive(event)) audio.stop();
      },
      onError(event: SyntheticEvent<HTMLVideoElement>) {
        if (!isActive(event)) return;
        setLoading(false);
        audio.stop();
        setNotice(VIDEO_FAILED);
        setPrepareNeighbors(true);
      },
    };
  };

  return { videos, activeSlot, muted, prepareNeighbors, notice, loading, prepare, activate, toggleSound, prepareAudio, setReading, videoEvents };
}

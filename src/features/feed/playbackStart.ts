// A fulfilled play() is not proof that the video clock has started. Wait for
// a moving frame, with timeupdate as fallback for browsers that skip callbacks.
export function createPlaybackStart() {
  let target: HTMLVideoElement | undefined;
  let cancelFrame: (() => void) | undefined;
  let baseline = 0;
  let moving = false;
  let generation = 0;

  function reset(video?: HTMLVideoElement) {
    generation++;
    cancelFrame?.();
    cancelFrame = undefined;
    target = video;
    baseline = video?.currentTime ?? 0;
    moving = false;
  }

  function watch(video: HTMLVideoElement, onStart: () => void, timeUpdate = false) {
    const token = generation;
    function check(progress: boolean) {
      if (token !== generation || video !== target || moving || video.paused || video.seeking || video.readyState < 3) return;
      if (progress && video.currentTime > baseline) {
        moving = true;
        cancelFrame?.();
        cancelFrame = undefined;
        onStart();
        return;
      }
      if (cancelFrame) return;
      if (typeof video.requestVideoFrameCallback === 'function') {
        const id = video.requestVideoFrameCallback((_, metadata) => {
          if (token !== generation) return;
          cancelFrame = undefined;
          check(metadata.mediaTime > baseline);
        });
        cancelFrame = () => video.cancelVideoFrameCallback(id);
      } else if (typeof requestAnimationFrame === 'function') {
        const id = requestAnimationFrame(() => {
          if (token !== generation) return;
          cancelFrame = undefined;
          check(true);
        });
        cancelFrame = () => cancelAnimationFrame(id);
      }
    }
    check(timeUpdate || typeof video.requestVideoFrameCallback !== 'function');
  }

  return { reset, watch, isMoving: (video: HTMLVideoElement) => moving && video === target };
}

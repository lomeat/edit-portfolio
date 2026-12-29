// Treat a wheel burst as one gesture regardless of the browser's delta units.
export function createWheelGesture() {
  let last = -Infinity;
  let start = -Infinity;
  let direction = 0;
  let uniform = true;
  let peak = 0;
  let trough = Infinity;
  return (deltaY, time) => {
    if (!deltaY) return false;
    const size = Math.abs(deltaY);
    const sign = Math.sign(deltaY);
    const idle = time - last >= 150;
    const reverse = sign !== direction && size >= 3;
    // A second flick can start before the first one's inertia stops.
    const renewed = time - start >= 180 && size >= Math.max(5, trough * 2.5);
    // Separate regularly spaced mouse detents from a decaying trackpad tail.
    uniform = uniform && size === peak;
    const repeatedStep = uniform && time - last >= 45;
    last = time;
    if (idle || reverse || renewed || repeatedStep) {
      direction = sign;
      start = time;
      uniform = true;
      peak = size;
      trough = Infinity;
      return true;
    }
    peak = Math.max(peak, size);
    if (size <= peak * .35) trough = Math.min(trough, size);
    return false;
  };
}

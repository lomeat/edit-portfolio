import { useLayoutEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { createWheelGesture } from './wheel-gesture.mjs';

type Direction = -1 | 0 | 1;
type MotionCallbacks = {
  onOffset(offsetPx: number, heightPx: number): void;
  onSettle(direction: Direction): void;
};
type Drag = {
  id: number;
  target: Element;
  x: number;
  y: number;
  axis: 'pending' | 'vertical' | 'horizontal';
  startedAt: number;
  peakOffset: number;
  sample: number;
  sampledAt: number;
  velocity: number;
};

const DRAG_SLOP = 6;

function directionOf(offset: number): Direction {
  return Math.sign(offset) as Direction;
}

function createMotion(element: HTMLElement, callbacks: RefObject<MotionCallbacks>) {
  let height = 0;
  let offset = 0;
  // Update only the three stable layers, not an inherited property on the whole feed.
  const slots = Array.from(element.querySelectorAll<HTMLElement>('.reel-slot'));
  function translate(value: number) {
    const transform = value ? `translate3d(0, ${-value}px, 0)` : '';
    for (const slot of slots) slot.style.transform = transform;
  }
  let drag: Drag | null = null;
  let startsWheelGesture = createWheelGesture();
  let animation = 0;
  let destination: Direction | null = null;
  let suppressClick = false;

  const isMoving = () => destination !== null || drag?.axis === 'vertical';
  const measure = () => element.getBoundingClientRect().height;

  function draw(next: number) {
    const clamped = Math.max(-height, Math.min(height, next));
    if (clamped === offset) return;
    offset = clamped;
    translate(offset);
    callbacks.current.onOffset(offset, height);
  }

  function finish(direction: Direction) {
    cancelAnimationFrame(animation);
    draw(direction * height);
    // The ring rebases in the same frame, while the destination is still in view.
    callbacks.current.onSettle(direction);
    destination = null;
    offset = 0;
    translate(0);
    element.dataset.moving = 'false';
  }

  function settle(direction: Direction, velocity = 0, fromWheel = false) {
    const from = offset;
    const distance = direction * height - from;
    destination = direction;
    element.dataset.moving = 'true';
    if (!distance || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish(direction);
      return;
    }

    const started = performance.now();
    const duration = fromWheel ? 190 : 108 + 152 * Math.abs(distance) / height;
    const tangent = fromWheel ? 1.5 : Math.max(0, Math.min(3, velocity * duration / distance));
    const tick = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - started) / duration));
      if (progress === 1) {
        finish(direction);
        return;
      }
      // Start at the release velocity and come to rest at the centered reel.
      const remaining = 1 - progress;
      const eased = progress * progress * (3 - 2 * progress) + tangent * progress * remaining * remaining;
      draw(from + distance * eased);
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
  }

  function pointerDown(event: PointerEvent) {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0) || drag) return;
    suppressClick = isMoving();
    if (suppressClick) return;
    height = measure();
    if (!height) return;

    const target = event.target instanceof Element ? event.target : element;
    target.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId, target, x: event.clientX, y: event.clientY, axis: 'pending',
      startedAt: event.timeStamp, peakOffset: 0,
      sample: 0, sampledAt: event.timeStamp, velocity: 0,
    };
  }

  function pointerMove(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const dy = drag.y - event.clientY;
    if (drag.axis === 'pending') {
      const dx = Math.abs(drag.x - event.clientX);
      if (Math.max(dx, Math.abs(dy)) < DRAG_SLOP) return;
      if (event.pointerType === 'touch' && dx >= Math.abs(dy) && dx < 12) return;
      drag.axis = Math.abs(dy) > dx ? 'vertical' : 'horizontal';
      suppressClick = true;
    }
    if (drag.axis !== 'vertical') return;
    if (dy !== drag.sample) {
      const now = event.timeStamp;
      drag.velocity = (dy - drag.sample) / Math.max(1, now - drag.sampledAt);
      drag.sample = dy;
      drag.sampledAt = now;
    }
    if (Math.abs(dy) > Math.abs(drag.peakOffset)) drag.peakOffset = dy;
    element.dataset.moving = 'true';
    draw(dy);
  }

  function pointerUp(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    pointerMove(event);
    const released = drag;
    drag = null;
    if (released.axis !== 'vertical') return;

    const velocity = event.timeStamp - released.sampledAt < 100 ? released.velocity : 0;
    const flick = Math.abs(offset) >= 18 && Math.abs(velocity) > .35 && offset * velocity > 0;
    const elapsed = Math.max(1, event.timeStamp - released.startedAt);
    const averageVelocity = offset / elapsed;
    const distance = Math.abs(offset);
    const microSwipe = event.pointerType === 'touch' && distance >= 9 &&
      distance > Math.abs(event.clientX - released.x) && offset * released.peakOffset > 0 &&
      distance >= Math.abs(released.peakOffset) * .75 &&
      (Math.abs(averageVelocity) >= .12 || (offset * velocity > 0 && Math.abs(velocity) >= .22));
    settle(Math.abs(offset) > height / 2 || flick || microSwipe ? directionOf(offset) : 0,
      microSwipe && Math.abs(averageVelocity) > Math.abs(velocity) ? averageVelocity : velocity);
  }

  function pointerCancel(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const wasVertical = drag.axis === 'vertical';
    drag = null;
    suppressClick = true;
    if (wasVertical) settle(0);
  }

  function onWheel(event: WheelEvent) {
    if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    event.preventDefault();
    // Track inertia even while animating so it cannot start another transition.
    if (!startsWheelGesture(event.deltaY, event.timeStamp) || drag || destination !== null) return;
    height = measure();
    if (height) settle(directionOf(event.deltaY), 0, true);
  }

  function onKeydown(event: KeyboardEvent) {
    const next = event.key === 'ArrowDown' || event.key === 'PageDown';
    const previous = event.key === 'ArrowUp' || event.key === 'PageUp';
    if (!next && !previous) return;
    event.preventDefault();
    if (event.repeat || drag || isMoving()) return;
    height = measure();
    if (height) settle(next ? 1 : -1);
  }

  function interrupt() {
    const grabbed = drag;
    drag = null;
    if (grabbed?.target.hasPointerCapture(grabbed.id)) grabbed.target.releasePointerCapture(grabbed.id);
    const wasMoving = destination !== null || grabbed?.axis === 'vertical';
    startsWheelGesture = createWheelGesture();
    if (!wasMoving) return;
    suppressClick = true;
    finish(destination ?? 0);
  }

  const onVisibilityChange = () => { if (document.hidden) interrupt(); };
  element.dataset.moving = 'false';
  // The target can leave a moving slot while the pointer stays in place.
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  element.addEventListener('keydown', onKeydown);
  window.addEventListener('blur', interrupt);
  window.addEventListener('resize', interrupt);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    pointerDown, pointerMove, pointerUp, pointerCancel, isMoving,
    consumeClick() {
      const suppressed = suppressClick;
      suppressClick = false;
      return suppressed;
    },
    dispose() {
      cancelAnimationFrame(animation);
      if (drag?.target.hasPointerCapture(drag.id)) drag.target.releasePointerCapture(drag.id);
      translate(0);
      delete element.dataset.moving;
      window.removeEventListener('wheel', onWheel, true);
      element.removeEventListener('keydown', onKeydown);
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('resize', interrupt);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}

export function useFeedMotion(container: RefObject<HTMLElement | null>, enabled: boolean, callbacks: MotionCallbacks) {
  const latest = useRef(callbacks);
  const motion = useRef<ReturnType<typeof createMotion> | null>(null);
  useLayoutEffect(() => { latest.current = callbacks; }, [callbacks]);
  useLayoutEffect(() => {
    if (!enabled || !container.current) return;
    const controller = createMotion(container.current, latest);
    motion.current = controller;
    return () => {
      motion.current = null;
      controller.dispose();
    };
  }, [container, enabled]);

  return {
    pointerHandlers: {
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => motion.current?.pointerDown(event.nativeEvent),
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => motion.current?.pointerMove(event.nativeEvent),
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => motion.current?.pointerUp(event.nativeEvent),
      onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => motion.current?.pointerCancel(event.nativeEvent),
      onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => motion.current?.pointerCancel(event.nativeEvent),
    },
    consumeClick: () => motion.current?.consumeClick() ?? false,
    isMoving: () => motion.current?.isMoving() ?? false,
  };
}

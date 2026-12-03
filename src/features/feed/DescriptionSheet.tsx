import { useId, useLayoutEffect, useMemo, useRef } from 'react';
import type { PointerEvent } from 'react';
import { compiler } from 'markdown-to-jsx';
import type { Reel } from '../../types/reel';
import { descriptionMarkdownOptions } from './descriptionMarkdown';
import { moveDescription } from './descriptionScroll.mjs';

type Drag = {
  id: number;
  fromHeader: boolean;
  startX: number;
  startY: number;
  lastY: number;
  lastTime: number;
  velocity: number;
  pull: number;
  active: boolean;
};

export function DescriptionSheet({ reel, open, onClose }: {
  reel: Reel;
  open: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);
  const glide = useRef(0);
  const closing = useRef(false);
  const backdropPressed = useRef(false);
  const dragged = useRef(false);
  const titleId = useId();
  const content = useMemo(
    () => compiler(reel.descriptionMarkdown, descriptionMarkdownOptions),
    [reel.descriptionMarkdown],
  );

  useLayoutEffect(() => {
    const element = dialog.current;
    const panel = sheet.current;
    if (!open || !element || element.open || !panel || !body.current) return;
    dragged.current = false;
    backdropPressed.current = false;
    element.showModal();
    body.current.scrollTop = 0;
    // Resolve the offscreen position before starting the visible transition.
    panel.getBoundingClientRect();
    element.dataset.visible = '';
  }, [open]);

  useLayoutEffect(() => () => cancelAnimationFrame(glide.current), []);

  const requestClose = () => {
    const element = dialog.current;
    const panel = sheet.current;
    if (!element?.open || !panel || closing.current) return;
    closing.current = true;
    drag.current = null;
    cancelAnimationFrame(glide.current);

    // Commit the last pointer position so a drag can continue directly into the exit.
    panel.getBoundingClientRect();
    panel.removeAttribute('data-dragging');
    element.removeAttribute('data-visible');
    element.dataset.closing = '';
    const animations = [...panel.getAnimations(), ...element.getAnimations()];
    const close = () => {
      if (closing.current && element.open) element.close();
    };
    if (animations.length) void Promise.allSettled(animations.map(animation => animation.finished)).then(close);
    else close();
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (closing.current || !event.isPrimary || event.button !== 0 || drag.current || !(event.target instanceof Element)) return;
    cancelAnimationFrame(glide.current);
    const fromHeader = Boolean(header.current?.contains(event.target) && !event.target.closest('button'));
    const fromBody = body.current?.contains(event.target);
    if (!fromHeader && !fromBody) return;
    // Keep tracking outside the sheet and let an undragged press click its original target.
    event.target.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      fromHeader,
      startX: event.clientX,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
      pull: 0,
      active: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    const scroller = body.current;
    if (!current || current.id !== event.pointerId || !scroller) return;
    if (!current.active) {
      const horizontal = Math.abs(event.clientX - current.startX);
      const vertical = Math.abs(event.clientY - current.startY);
      if (horizontal > 6 && horizontal > vertical) {
        dragged.current = true;
        drag.current = null;
        return;
      }
      if (vertical < 6) return;
      current.active = true;
      dragged.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = '';
    }

    const deltaY = event.clientY - current.lastY;
    if (current.fromHeader) {
      current.pull = Math.max(0, current.pull + deltaY);
    } else {
      const next = moveDescription(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight, current.pull, deltaY);
      scroller.scrollTop = next.scrollTop;
      current.pull = next.pull;
    }
    const elapsed = event.timeStamp - current.lastTime;
    if (elapsed > 0) current.velocity = deltaY / elapsed;
    current.lastY = event.clientY;
    current.lastTime = event.timeStamp;
    event.currentTarget.style.setProperty('--sheet-pull', `${current.pull}px`);
  };

  const finishDrag = (event: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;

    const velocity = event.timeStamp - current.lastTime < 70 ? current.velocity : 0;
    if (!cancelled && current.active && (current.pull >= 76 || (current.pull >= 28 && velocity > 0.65))) {
      requestClose();
      return;
    }
    delete event.currentTarget.dataset.dragging;
    event.currentTarget.style.removeProperty('--sheet-pull');
    if (cancelled || !current.active) return;

    const scroller = body.current;
    if (current.fromHeader || current.pull > 0 || !scroller || Math.abs(velocity) < 0.2) return;
    let speed = Math.max(-2.2, Math.min(2.2, -velocity));
    let lastFrame = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min(32, now - lastFrame);
      lastFrame = now;
      scroller.scrollTop += speed * elapsed;
      speed *= Math.exp(-elapsed / 130);
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (Math.abs(speed) >= 0.08 && scroller.scrollTop > 0 && scroller.scrollTop < maxScroll) {
        glide.current = requestAnimationFrame(tick);
      }
    };
    glide.current = requestAnimationFrame(tick);
  };

  return <dialog
    className="reel-description"
    ref={dialog}
    aria-labelledby={titleId}
    onPointerDownCapture={event => {
      if (!event.isPrimary) return;
      dragged.current = false;
      backdropPressed.current = event.target === event.currentTarget;
    }}
    onClick={event => {
      if (backdropPressed.current && event.target === event.currentTarget) requestClose();
      backdropPressed.current = false;
    }}
    onCancel={event => {
      event.preventDefault();
      requestClose();
    }}
    onClose={event => {
      cancelAnimationFrame(glide.current);
      drag.current = null;
      closing.current = false;
      event.currentTarget.removeAttribute('data-visible');
      event.currentTarget.removeAttribute('data-closing');
      sheet.current?.removeAttribute('data-dragging');
      sheet.current?.style.removeProperty('--sheet-pull');
      onClose();
    }}
  >
    <article
      ref={sheet}
      className="reel-description__sheet"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={event => finishDrag(event, false)}
      onPointerCancel={event => finishDrag(event, true)}
      onLostPointerCapture={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) finishDrag(event, true);
      }}
      onCopy={event => event.preventDefault()}
      onContextMenu={event => event.preventDefault()}
      onDragStart={event => event.preventDefault()}
      onClickCapture={event => {
        if (!dragged.current || event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <header ref={header} className="reel-description__header">
        <h2 id={titleId}>{reel.title}</h2>
        <button type="button" className="reel-description__close" aria-label="Закрыть описание" onClick={requestClose}>×</button>
      </header>
      <div
        ref={body}
        className="reel-description__body"
        tabIndex={0}
        role="region"
        aria-label="Полное описание работы"
        onWheel={() => cancelAnimationFrame(glide.current)}
      >
        {content}
      </div>
      <footer className="reel-description__footer">
        <a
          className="reel-description__order"
          href="https://t.me/lomeat"
          target="_blank"
          rel="noopener noreferrer"
          draggable={false}
        >
          Заказать монтаж
        </a>
      </footer>
    </article>
  </dialog>;
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import type { Reel } from '../../types/reel';
import { reelHref } from '../../data/reel-links.mjs';
import { ReelTags } from './ReelTags';
import { SoundIcon } from './SoundIcon';
import { advance, slotRole, wrap } from './navigation.mjs';
import { useFeedMotion } from './useFeedMotion';
import { useFeedPlayback } from './useFeedPlayback';
import { cacheVideos, subscribeVideoCache, videoUrl } from './videoCache';
import './feed.css';

const avatarUrl = new URL('./lomeat-avatar.jpg', import.meta.url).href;

/** Three stable media elements rotate positions, without remounting the playing one. */
export function ReelsFeed({ reels }: { reels: readonly Reel[] }) {
  const [position, setPosition] = useState({ index: 0, centerSlot: 0 });
  const [soundPromptDismissed, setSoundPromptDismissed] = useState(false);
  const positionRef = useRef(position);
  const container = useRef<HTMLElement>(null);
  const playedInGesture = useRef(new Set([position.centerSlot]));
  const slotSources = useRef<{ source: string; url: string }[]>([]);
  const initialUrl = useRef(reels[0] && videoUrl(reels[0].src));
  const [, refreshCache] = useState(0);
  const count = reels.length;
  const activeId = reels[position.index]?.id;
  useEffect(() => {
    if (!activeId) return;
    const href = reelHref(window.location.href, activeId);
    if (href !== window.location.href) window.history.replaceState(window.history.state, '', href);
  }, [activeId]);

  const { videos, activeSlot, muted, prepareNeighbors, notice, loading, prepare, activate, toggleSound, prepareAudio, videoEvents } =
    useFeedPlayback(initialUrl.current, reels[0]?.src);

  const prefetch = useCallback((index: number) => {
    const [current, next, second, ...rest] = [...reels.slice(index), ...reels.slice(0, index)];
    const previous = reels[wrap(index - 1, count)];
    prepareAudio([...new Set([current, next, second, previous].filter(reel => reel !== undefined).map(reel => reel.src))]);
    cacheVideos([next, second, current, ...rest].filter(reel => reel !== undefined).map(reel => reel.src));
  }, [count, prepareAudio, reels]);

  useEffect(() => {
    const unsubscribe = subscribeVideoCache(() => refreshCache(revision => revision + 1));
    prefetch(positionRef.current.index);
    return unsubscribe;
  }, [prefetch]);

  const onOffset = useCallback((offset: number, height: number) => {
    if (count < 2) return;
    const { index, centerSlot } = positionRef.current;
    const direction = Math.sign(offset);
    const neighborSlot = wrap(centerSlot + direction, 3);
    if (direction) prepare(neighborSlot, slotSources.current[neighborSlot].url, !playedInGesture.current.has(neighborSlot));

    // At exactly half keep the current source, including while reversing direction.
    const distance = Math.abs(offset);
    if (distance === height / 2) return;
    const neighborDominates = distance > height / 2;
    const slot = neighborDominates ? neighborSlot : centerSlot;
    if (slot === activeSlot.current) return;

    const selected = wrap(index + (neighborDominates ? direction : 0), count);
    activate(slot, slotSources.current[slot].url, !playedInGesture.current.has(slot), reels[selected].src);
    playedInGesture.current.add(slot);
    prefetch(selected);
  }, [activate, activeSlot, count, prepare, prefetch, reels]);

  const onSettle = useCallback((direction: -1 | 0 | 1) => {
    const current = positionRef.current;
    if (direction === 0) {
      playedInGesture.current = new Set([current.centerSlot]);
      return;
    }

    const feed = container.current;
    if (feed && document.activeElement !== feed && feed.contains(document.activeElement)) {
      feed.focus({ preventScroll: true });
    }
    const next = advance(current.index, current.centerSlot, direction, count);
    positionRef.current = next;
    playedInGesture.current = new Set([next.centerSlot]);
    // Update slot positions in the same frame that the motion hook clears its offset.
    flushSync(() => setPosition(next));
  }, [count]);

  const { pointerHandlers, consumeClick, isMoving } = useFeedMotion(container, count > 1, { onOffset, onSettle });

  const toggleSoundFromInput = (clickDetail = 0) => {
    if ((clickDetail > 0 && consumeClick()) || isMoving()) return;
    setSoundPromptDismissed(true);
    toggleSound();
  };
  const soundPromptHidden = soundPromptDismissed || loading || Boolean(notice);

  if (!count) return <main className="empty" role="status">Пока нет видео</main>;

  return <div className="reel-layout">
    <main
      className="feed"
      ref={container}
      tabIndex={0}
      aria-label="Лента работ. Листайте вверх и вниз. Нажмите на видео для звука."
      data-active-id={activeId}
      data-muted={muted}
      onClick={event => toggleSoundFromInput(event.detail)}
      onContextMenu={event => event.preventDefault()}
      onDragStart={event => event.preventDefault()}
      onKeyDown={event => {
        if (event.target === event.currentTarget && (event.key === ' ' || event.key === 'Enter')) {
          event.preventDefault();
          toggleSoundFromInput();
        }
      }}
      {...pointerHandlers}
    >
      {(count === 1 ? [0] : [0, 1, 2]).map(slot => {
        const role = count === 1 ? 0 : slotRole(slot, position.centerSlot);
        const index = wrap(position.index + role, count);
        const reel = reels[index];
        const attached = role === 0 || prepareNeighbors;
        const previous = slotSources.current[slot];
        if (previous?.source !== reel.src || (slot !== activeSlot.current && !playedInGesture.current.has(slot) && !isMoving())) {
          slotSources.current[slot] = { source: reel.src, url: videoUrl(reel.src) };
        }
        return (
          <section
            key={slot}
            className="reel-slot"
            style={{ '--slot-position': role } as CSSProperties}
            aria-hidden={role !== 0}
            inert={role !== 0}
            data-reel-id={reel.id}
          >
            <div className="video-frame">
              <video
                ref={element => { videos.current[slot] = element; }}
                src={attached ? slotSources.current[slot].url : undefined}
                loop
                playsInline
                muted
                controls={false}
                controlsList="nodownload noremoteplayback"
                preload={role >= 0 ? 'auto' : 'metadata'}
                disablePictureInPicture
                disableRemotePlayback
                aria-label={`Работа ${index + 1}`}
                {...videoEvents(slot)}
                onContextMenu={event => event.preventDefault()}
                draggable={false}
              />
              <div
                className="reel-info"
                onClickCapture={event => {
                  if (event.detail && (event.target as Element).closest('.pill-strip') && (consumeClick() || isMoving())) {
                    event.stopPropagation();
                  }
                }}
                onClick={event => event.stopPropagation()}
              >
                <a
                  className="reel-info__author-row"
                  href="https://t.me/lomeat"
                  target="_blank"
                  rel="noopener noreferrer"
                  draggable={false}
                  onClick={event => {
                    if ((event.detail > 0 && consumeClick()) || isMoving()) event.preventDefault();
                  }}
                >
                  <span className="reel-info__avatar">
                    <img src={avatarUrl} alt="" draggable={false} />
                  </span>
                  <span className="reel-info__author">Мышб <span className="reel-info__handle">@lomeat</span></span>
                  <span className="reel-info__order">
                    Заказать монтаж
                    {role === 0 && <svg className="reel-info__shine" aria-hidden="true">
                      <rect width="100%" height="100%" rx="7.5" pathLength="100" strokeDasharray="14 36" />
                      <rect width="100%" height="100%" rx="7.5" pathLength="100" strokeDasharray="0 3 8 39" />
                      <rect width="100%" height="100%" rx="7.5" pathLength="100" strokeDasharray="0 5 4 41" />
                    </svg>}
                  </span>
                </a>
                <ReelTags key={reel.id + (role === 0 ? ":active" : ":neighbor")} title={reel.title} author={reel.author} categories={reel.categories} tags={reel.tags} difficulty={reel.difficulty} />
              </div>
            </div>
          </section>
        );
      })}
      <header className="portfolio-header">
        <button
          type="button"
          className="portfolio-header__sound"
          aria-label={muted ? 'Включить звук' : 'Выключить звук'}
          aria-pressed={!muted}
          onClick={event => {
            event.stopPropagation();
            toggleSoundFromInput(event.detail);
          }}
        >
          <SoundIcon muted={muted} />
        </button>
        <h1>Портфолио</h1>
      </header>
      <div className="sound-prompt" data-hidden={soundPromptHidden} aria-hidden={soundPromptHidden}>
        <span className="sound-prompt__icon"><SoundIcon muted /></span>
        <span className="sound-prompt__text">Коснись, чтобы включить звук</span>
      </div>
      {notice ? <div className="notice" role="status">{notice}</div> : loading && (
        <div className="notice notice--loading" role="status" aria-label="МЫШБ @LOMEAT, видео загружается">
          МЫШБ<br />@LOMEAT
        </div>
      )}
    </main>
  </div>;
}

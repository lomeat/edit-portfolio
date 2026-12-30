import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Reel } from '../../types/reel';
import { hiddenPills } from './pillLayout.mjs';

const SHOW_REEL_TITLES = false;

function PillStrip({ className, label, children, active }: {
  active: boolean;
  className: string;
  label: string;
  children: ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [remaining, setRemaining] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  useLayoutEffect(() => {
    if (!active) {
      setClosing(false);
      setExpanded(false);
    }
  }, [active]);
  const work = className === 'reel-tags__work';

  useLayoutEffect(() => {
    const row = list.current!;
    const strip = row.parentElement!;
    const control = row.lastElementChild as HTMLLIElement;
    const items = Array.from(row.children).slice(0, -1) as HTMLLIElement[];
    let measuredWidth = -1;
    const measure = () => {
      for (const item of items) if (item.hidden) item.hidden = false;
      measuredWidth = row.getBoundingClientRect().width;
      const gap = parseFloat(getComputedStyle(row).columnGap);
      const bounds = items.map(item => item.getBoundingClientRect());
      const button = control.firstElementChild!;
      const buttonWidth = parseFloat(getComputedStyle(button).width);
      const count = hiddenPills(bounds.map(item => item.width), measuredWidth, gap, buttonWidth);
      setRemaining(count);
      if (!count && expanded) setExpanded(false);
      if (control.hidden !== !count) control.hidden = !count;
      const open = expanded && count > 0;
      const collapsing = closing && count > 0;
      // Flex stretches each item to its line height. Read the actual first
      // line before hiding overflow, including a wrapped long single label.
      const height = open ? row.getBoundingClientRect().height
        : count === items.length ? button.getBoundingClientRect().height : bounds[0].height;
      items.forEach((item, index) => {
        const extra = index >= items.length - count;
        item.toggleAttribute('data-extra', extra);
        if (extra && !open && !collapsing) item.hidden = true;
      });
      if (strip.style.height !== height + 'px') strip.style.height = height + 'px';
    };
    measure();
    const observer = new ResizeObserver(([entry]) => {
      // Ignore initial delivery and height changes caused by our own collapse.
      if (Math.abs(entry.contentRect.width - measuredWidth) > .01) measure();
    });
    observer.observe(row);
    document.fonts.addEventListener('loadingdone', measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  // The parent keys the component by reel ID. Role changes keep the same pills.
  }, [expanded, closing]);

  const toggle = () => {
    setClosing(expanded && !matchMedia('(prefers-reduced-motion: reduce)').matches);
    setExpanded(!expanded);
  };

  // A reversed or interrupted transition may never fire transitionend.
  useLayoutEffect(() => {
    if (!closing) return;
    const timeout = setTimeout(() => setClosing(false), 260);
    return () => clearTimeout(timeout);
  }, [closing]);

  return <div className="pill-strip" data-work={work || undefined}
    data-overflow={remaining > 0 || undefined} data-expanded={expanded || undefined}
    onClick={work && remaining ? toggle : undefined}
    onTransitionEnd={event => {
      if (event.propertyName === 'height') setClosing(false);
    }}>
    <ul className={className} ref={list} aria-label={label}>
      {children}
      <li className="pill-strip__control" hidden={!remaining}>
        <button type="button" aria-expanded={expanded} onClick={work ? undefined : toggle}
          aria-label={expanded ? 'Свернуть: ' + label : label + ', ещё ' + remaining}>
          {expanded ? <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 10.5 8 5.5 13 10.5" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" />
          </svg> : '+' + remaining}
        </button>
      </li>
    </ul>
  </div>;
}

export const ReelTags = memo(function ReelTags({ active, title, author, categories = [], tags = [], difficulty }: {
  active: boolean;
  title: string;
  author?: string;
  categories?: readonly string[];
  tags?: readonly string[];
  difficulty?: Reel['difficulty'];
}) {
  const normalizedAuthor = author?.trim().toLocaleLowerCase('ru');
  const showTitle = SHOW_REEL_TITLES && Boolean(title);
  const hasHeading = showTitle || categories.length > 0;
  const hasWork = Boolean(difficulty) || tags.length > 0;
  if (!hasHeading && !hasWork) return null;

  return <div className="reel-tags">
    {hasHeading && <div className="reel-tags__heading">
      {showTitle && <span className="reel-tags__title">{title}</span>}
      {categories.length > 0 && <PillStrip active={active} className="reel-tags__categories" label="Категории ролика">
        {categories.map(category => <li key={category} className={normalizedAuthor && category.trim().toLocaleLowerCase('ru') === normalizedAuthor ? 'reel-tags__author' : undefined}>{category.charAt(0).toLocaleUpperCase('ru') + category.slice(1)}</li>)}
      </PillStrip>}
    </div>}
    {hasWork && <PillStrip active={active} className="reel-tags__work" label="Сложность и выполненные работы">
      {difficulty && <li className="reel-tags__difficulty" data-difficulty={difficulty}>{difficulty}</li>}
      {tags.map(tag => <li key={tag}>{tag.toLocaleLowerCase('ru')}</li>)}
    </PillStrip>}
  </div>;
});

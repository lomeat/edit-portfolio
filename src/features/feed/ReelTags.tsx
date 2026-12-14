import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Reel } from '../../types/reel';
import { pillLayout } from './pillLayout.mjs';

function PillStrip({ className, label, children }: {
  className: string;
  label: string;
  children: ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [remaining, setRemaining] = useState(0);

  useLayoutEffect(() => {
    const row = list.current!;
    const items = Array.from(row.children);
    let ends: number[] = [];
    let width = 0;
    const update = () => {
      const layout = pillLayout(ends, width, Math.max(0, row.scrollLeft), 41);
      setRemaining(layout.remaining);
      row.style.clipPath = layout.remaining ? 'inset(0 ' + (width - layout.visible) + 'px 0 0)' : '';
      row.parentElement!.style.setProperty('--counter-left', (layout.visible + 5) + 'px');
    };
    const measure = () => {
      const rect = row.getBoundingClientRect();
      width = rect.width;
      ends = items.map(item => item.getBoundingClientRect().right - rect.left + row.scrollLeft);
      update();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    items.forEach(item => observer.observe(item));
    row.addEventListener('scroll', update);
    return () => {
      observer.disconnect();
      row.removeEventListener('scroll', update);
    };
  }, [children]);

  return <div className="pill-strip">
    <ul className={className} ref={list} aria-label={label}>{children}</ul>
    {remaining > 0 && <button type="button" aria-label={label + ', ещё ' + remaining}
      onClick={() => {
        const row = list.current!;
        row.scrollTo({ left: row.scrollWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      }}>+{remaining}</button>}
  </div>;
}

export function ReelTags({ title, author, categories = [], tags = [], difficulty }: {
  title: string;
  author?: string;
  categories?: readonly string[];
  tags?: readonly string[];
  difficulty?: Reel['difficulty'];
}) {
  const normalizedAuthor = author?.trim().toLocaleLowerCase('ru');

  return <div className="reel-tags">
    <div className="reel-tags__heading">
      <span className="reel-tags__title">{title}</span>
      {categories.length > 0 && <PillStrip className="reel-tags__categories" label="Категории ролика">
        {categories.map(category => <li key={category} className={normalizedAuthor && category.trim().toLocaleLowerCase('ru') === normalizedAuthor ? 'reel-tags__author' : undefined}>{category.charAt(0).toLocaleUpperCase('ru') + category.slice(1)}</li>)}
      </PillStrip>}
    </div>
    {(difficulty || tags.length > 0) && <PillStrip className="reel-tags__work" label="Сложность и выполненные работы">
      {difficulty && <li className="reel-tags__difficulty" data-difficulty={difficulty}>{difficulty}</li>}
      {tags.map(tag => <li key={tag}>{tag.toLocaleLowerCase('ru')}</li>)}
    </PillStrip>}
  </div>;
}

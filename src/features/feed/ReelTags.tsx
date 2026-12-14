import { useLayoutEffect, useRef } from 'react';
import type { Reel } from '../../types/reel';

export function ReelTags({ title, author, categories = [], tags = [], difficulty }: {
  title: string;
  author?: string;
  categories?: readonly string[];
  tags?: readonly string[];
  difficulty?: Reel['difficulty'];
}) {
  const heading = useRef<HTMLDivElement>(null);
  const categoryGroup = useRef<HTMLUListElement>(null);
  const normalizedAuthor = author?.trim().toLocaleLowerCase('ru');

  useLayoutEffect(() => {
    const row = heading.current;
    const group = categoryGroup.current;
    if (!row || !group) return;
    const updateSeparator = () => {
      const inline = group.getBoundingClientRect().left > row.getBoundingClientRect().left + 1;
      group.toggleAttribute('data-inline', inline);
    };
    updateSeparator();
    const observer = new ResizeObserver(updateSeparator);
    observer.observe(row);
    observer.observe(group);
    if (row.firstElementChild) observer.observe(row.firstElementChild);
    document.fonts.addEventListener('loadingdone', updateSeparator);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', updateSeparator);
    };
  }, [title, categories]);

  return <div className="reel-tags">
    <div ref={heading} className="reel-tags__heading">
      <span className="reel-tags__title">{title}</span>
      {categories.length > 0 && <ul ref={categoryGroup} className="reel-tags__categories" aria-label="Категории ролика">
        {categories.map(category => <li key={category} className={normalizedAuthor && category.trim().toLocaleLowerCase('ru') === normalizedAuthor ? 'reel-tags__author' : undefined}>{category.charAt(0).toLocaleUpperCase('ru') + category.slice(1)}</li>)}
      </ul>}
    </div>
    {(difficulty || tags.length > 0) && <ul className="reel-tags__work" aria-label="Сложность и выполненные работы">
      {difficulty && <li className="reel-tags__difficulty" data-difficulty={difficulty}>{difficulty}</li>}
      {tags.map(tag => <li key={tag}>{tag.toLocaleLowerCase('ru')}</li>)}
    </ul>}
  </div>;
}

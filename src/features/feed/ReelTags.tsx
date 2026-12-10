import type { Reel } from '../../types/reel';

export function ReelTags({ title, categories = [], tags = [], difficulty }: {
  title: string;
  categories?: readonly string[];
  tags?: readonly string[];
  difficulty?: Reel['difficulty'];
}) {
  return <div className="reel-tags">
    <div className="reel-tags__heading">
      <span className="reel-tags__title">{title}</span>
      {categories.length > 0 && <>
        <span className="reel-tags__dot" aria-hidden="true" />
        <ul className="reel-tags__categories" aria-label="Категории ролика">
          {categories.map(category => <li key={category}>{category.charAt(0).toLocaleUpperCase('ru') + category.slice(1)}</li>)}
        </ul>
      </>}
    </div>
    {(difficulty || tags.length > 0) && <ul className="reel-tags__work" aria-label="Сложность и выполненные работы">
      {difficulty && <li className="reel-tags__difficulty" data-difficulty={difficulty}>{difficulty}</li>}
      {tags.map(tag => <li key={tag}>{tag.toLocaleLowerCase('ru')}</li>)}
    </ul>}
  </div>;
}

export function ReelTags({ title, topicTags = [], workTags = [] }: {
  title: string;
  topicTags?: readonly string[];
  workTags?: readonly string[];
}) {
  return <div className="reel-tags">
    <div className="reel-tags__heading">
      <span className="reel-tags__title">{title}</span>
      {topicTags.length > 0 && <>
        <span className="reel-tags__dot" aria-hidden="true" />
        <ul className="reel-tags__topics" aria-label="Темы ролика">
          {topicTags.map(tag => <li key={tag}>{tag}</li>)}
        </ul>
      </>}
    </div>
    {workTags.length > 0 && <ul className="reel-tags__work" aria-label="Выполненные работы">
      {workTags.map(tag => <li key={tag}>{tag}</li>)}
    </ul>}
  </div>;
}

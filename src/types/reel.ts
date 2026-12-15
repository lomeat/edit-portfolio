export type Reel = {
  id: string;
  pinned?: boolean;
  addedAt?: string;
  src: string;
  title: string;
  author?: string;
  descriptionMarkdown: string;
  categories?: readonly string[];
  tags?: readonly string[];
  difficulty?: 'сложный' | 'средний' | 'простой';
};

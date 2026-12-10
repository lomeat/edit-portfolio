export type Reel = {
  id: string;
  src: string;
  title: string;
  descriptionMarkdown: string;
  topicTags?: readonly string[];
  workTags?: readonly string[];
};

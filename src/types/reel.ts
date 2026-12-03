export type Reel = {
  id: string;
  src: string;
  title: string;
  description: string;
  steps: readonly { title: string; detail: string }[];
};

export type Article = {
  title: string;
  publisher: string;
  publishedAt: string;
  url: string;
  instrumentId: string;
  relevance: 'entity' | 'keyword';
  summary: string | null;
};

'use client';
import { useEffect, useState } from 'react';
import type { Article } from '../types';
export function NewsList({ instrumentId }: { instrumentId: string }) {
  const [state, setState] = useState<{
    articles: Article[];
    error: { message: string } | null;
    fetchedAt: string | null;
  } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setState(null);
    fetch('/api/news?instrumentId=' + encodeURIComponent(instrumentId), {
      signal: abort.signal,
      cache: 'no-store',
    })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(setState)
      .catch(() => {
        if (!abort.signal.aborted)
          setState({
            articles: [],
            error: { message: '뉴스를 불러오지 못했습니다.' },
            fetchedAt: null,
          });
      });
    return () => abort.abort();
  }, [instrumentId]);
  if (!state) return <p className="muted">뉴스를 확인하고 있어요…</p>;
  return (
    <div className="news-list">
      {state.error && <p role="status">{state.error.message}</p>}
      {!state.error && !state.articles.length && <p className="muted">확인된 기사가 없습니다.</p>}
      {state.articles.map((article) => (
        <article key={article.url}>
          <a href={article.url} target="_blank" rel="noopener noreferrer">
            {article.title}
          </a>
          <p className="muted">
            {article.publisher} ·{' '}
            {new Date(article.publishedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} ·{' '}
            {article.relevance === 'entity' ? '종목 식별자 일치' : '이름 검색 결과'}
          </p>
          {article.summary && <p>{article.summary}</p>}
        </article>
      ))}
    </div>
  );
}

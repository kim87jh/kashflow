import { z } from 'zod';
import { api } from '@/lib/api';
import { getNews } from '@/modules/news/server/marketaux';
export async function GET(request: Request) {
  return api(request, (ctx) =>
    getNews(ctx, z.uuid().parse(new URL(request.url).searchParams.get('instrumentId')), new Date()),
  );
}

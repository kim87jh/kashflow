import { api } from '@/lib/api';
import { mutationSchema } from '@/modules/ledger/schema';
import { saveScheduleChanges } from '@/modules/schedules/server/service';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    return saveScheduleChanges(ctx, body.input, mutationSchema.parse(body.meta));
  });
}

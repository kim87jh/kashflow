import { api } from '@/lib/api';
import { mutationSchema } from '@/modules/ledger/schema';
import { registerInstrument, saveHolding } from '@/modules/investments/server/holdings';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    const instrument = body.input.instrument
      ? await registerInstrument(ctx, body.input.instrument)
      : null;
    return saveHolding(
      ctx,
      { ...body.input, instrumentId: instrument?.id ?? body.input.instrumentId },
      mutationSchema.parse(body.meta),
    );
  });
}

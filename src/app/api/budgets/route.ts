import { api } from '@/lib/api';
import { mutationSchema, idSchema } from '@/modules/ledger/schema';
import { setBudget, resetMonthlyBudget, monthSchema } from '@/modules/budgets/server/service';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    await setBudget(ctx, body.input, mutationSchema.parse(body.meta));
    return { saved: true };
  });
}
export async function DELETE(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    await resetMonthlyBudget(
      ctx,
      idSchema.parse(body.input.categoryId),
      monthSchema.parse(body.input.month),
      mutationSchema.parse(body.meta),
    );
    return { deleted: true };
  });
}

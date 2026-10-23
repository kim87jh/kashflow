import 'server-only';
import type { SessionContext } from './auth';
import { requireSessionContext } from './auth';
import { DomainError, errorResponse } from './errors';
import type { Json } from './supabase/database.types';
import { hasSameOrigin } from './request-origin';
export function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}
export function checkDatabaseError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  const m = error.message;
  if (m.includes('CONFLICT') || error.code === '23505')
    throw new DomainError(
      'CONFLICT',
      '다른 변경이 반영되었습니다. 최신 상태를 확인해 주세요.',
      409,
    );
  if (m.includes('NOT_FOUND')) throw new DomainError('NOT_FOUND', '항목을 찾을 수 없습니다.', 404);
  if (m.includes('PLAN_CHANGE_AFTER_PAYMENT'))
    throw new DomainError(
      'PLAN_CHANGE_AFTER_PAYMENT',
      '변경일 이후에 이미 결제 완료한 회차가 있어요. 그 결제를 먼저 취소하거나 변경일을 뒤로 옮겨 주세요.',
      422,
    );
  if (m.includes('INVALID_PLAN_CHANGE'))
    throw new DomainError('INVALID_PLAN_CHANGE', '요금제 변경 내용을 확인해 주세요.', 422);
  if (m.includes('INVALID_CURRENCY'))
    throw new DomainError('INVALID_CURRENCY', '외화 금액은 지출·환불·수입에만 쓸 수 있어요.', 422);
  if (m.includes('INVALID_PAYMENT_METHOD'))
    throw new DomainError(
      'INVALID_PAYMENT_METHOD',
      '결제수단(카드)과 연결 계좌를 확인해 주세요.',
      422,
    );
  if (error.code === '42501' || error.code === '23503')
    throw new DomainError('FORBIDDEN', '연결할 수 없는 계좌 또는 항목입니다.', 403);
  if (m.includes('OVERPAYMENT'))
    throw new DomainError('OVERPAYMENT', '상환 원금이 남은 원금을 초과합니다.', 422);
  if (m.includes('DEBT_HAS_PAYMENTS'))
    throw new DomainError('DEBT_HAS_PAYMENTS', '상환 이력이 있는 부채는 삭제할 수 없습니다.', 422);
  if (m.includes('DEBT_BASIS_LOCKED'))
    throw new DomainError(
      'DEBT_BASIS_LOCKED',
      '상환 이력이 있으면 등록 원금과 기준일을 바꿀 수 없습니다.',
      422,
    );
  if (m.includes('USE_DEBT_PAYMENT_COMMAND'))
    throw new DomainError('USE_DEBT_PAYMENT', '상환 기록은 부채 관리에서 수정해 주세요.', 422);
  if (m.includes('PAST_REVISION_LOCKED'))
    throw new DomainError(
      'PAST_REVISION_LOCKED',
      '조건 변경은 오늘 이후 적용일을 선택해 주세요.',
      422,
    );
  if (m.includes('INVALID_PAYMENT_KIND'))
    throw new DomainError(
      'INVALID_PAYMENT_KIND',
      '연결된 회차의 거래 종류는 연결을 해제한 뒤 변경해 주세요.',
      422,
    );
  if (m.includes('FUTURE_DATE'))
    throw new DomainError('FUTURE_DATE', '미래 거래는 예정 거래로 등록해 주세요.', 422);
  if (m.includes('RESTORE_DELETED_CATEGORY_FIRST'))
    throw new DomainError(
      'RESTORE_DELETED_CATEGORY_FIRST',
      '삭제된 카테고리에 연결된 기록이 있어요. 먼저 새 이름을 붙여 되살려 주세요.',
      422,
    );
  if (m.includes('CATEGORY_IN_USE'))
    throw new DomainError(
      'CATEGORY_IN_USE',
      '이 카테고리를 쓰는 구독·일정이나 부채가 있어요. 그 항목의 카테고리를 먼저 바꿔 주세요.',
      422,
    );
  if (m.includes('CATEGORY_KIND_LOCKED'))
    throw new DomainError(
      'CATEGORY_KIND_LOCKED',
      '기록이 있는 카테고리는 수입/지출 구분을 바꿀 수 없어요.',
      422,
    );
  if (m.includes('CANCEL_REASON_REQUIRED'))
    throw new DomainError('CANCEL_REASON_REQUIRED', '취소 사유를 입력해 주세요.', 422);
  if (m.includes('REFUND_REASON'))
    throw new DomainError(
      'REFUND_REASON_REQUIRED',
      '원래 지출을 초과하는 환불은 사유를 입력해 주세요.',
      422,
    );
  throw new DomainError('INVALID_DATA', '입력 내용이나 항목 간 연결을 확인해 주세요.', 422);
}
export async function api(
  request: Request,
  run: (ctx: SessionContext) => Promise<unknown>,
): Promise<Response> {
  try {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (!hasSameOrigin(request))
        throw new DomainError('INVALID_ORIGIN', '허용되지 않은 요청입니다.', 403);
    }
    const ctx = await requireSessionContext();
    return Response.json(await run(ctx), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}

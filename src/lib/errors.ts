import { ZodError } from 'zod';
export class DomainError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 422,
  ) {
    super(message);
  }
}
export function errorResponse(error: unknown): Response {
  if (error instanceof DomainError)
    return Response.json(
      { code: error.code, message: error.message },
      { status: error.status, headers: { 'Cache-Control': 'private, no-store' } },
    );
  if (error instanceof ZodError)
    return Response.json(
      { code: 'INVALID_INPUT', message: error.issues[0]?.message || '입력 내용을 확인해 주세요.' },
      { status: 422, headers: { 'Cache-Control': 'private, no-store' } },
    );
  return Response.json(
    { code: 'INTERNAL_ERROR', message: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' },
    { status: 500, headers: { 'Cache-Control': 'private, no-store' } },
  );
}

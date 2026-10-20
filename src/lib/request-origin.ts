// Next may use its bind address in request.url; Host is the browser's destination.
export function hasSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return (
      ['http:', 'https:'].includes(parsed.protocol) &&
      parsed.host === (request.headers.get('host') ?? new URL(request.url).host)
    );
  } catch {
    return false;
  }
}

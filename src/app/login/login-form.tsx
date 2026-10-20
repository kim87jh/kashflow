'use client';
import { useFormStatus } from 'react-dom';
import { ArrowUpRight } from 'lucide-react';
import { signIn } from './actions';
function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className="button primary large" disabled={pending}>
      {pending ? '로그인 중…' : '로그인'}
      <ArrowUpRight size={18} />
    </button>
  );
}
export function LoginForm({ error }: { error?: string }) {
  const message =
    error === 'invalid'
      ? '이메일과 비밀번호를 확인해 주세요.'
      : error === 'unavailable'
        ? '연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'
        : '';
  return (
    <form action={signIn} className="form-stack">
      <label>
        이메일
        <input
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
      </label>
      <label>
        비밀번호
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="비밀번호를 입력하세요"
          required
        />
      </label>
      {message && (
        <p role="alert" className="error-text">
          {message}
        </p>
      )}
      <SubmitButton />
    </form>
  );
}

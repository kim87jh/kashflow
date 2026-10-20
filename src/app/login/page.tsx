import { LoginForm } from './login-form';
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="login-page">
      <div className="login-story">
        <a className="brand" href="/">
          {' '}
          <span className="brand-mark">
            k<span>↗</span>
          </span>{' '}
          Kashflow<span className="brand-dot">.</span>
        </a>
        <div>
          <div className="eyebrow">YOUR MONEY, IN PERSPECTIVE</div>
          <h1>
            오늘의 기록이
            <br />
            내일의 여유로.
          </h1>
          <p>
            흩어진 돈의 흐름을 모으고,
            <br />더 나은 내일을 계획하세요.
          </p>
        </div>
        <span className="story-footer">조금 더 선명한 나의 금융 생활</span>
      </div>
      <section className="login-panel">
        <div className="login-card">
          <span className="eyebrow">WELCOME BACK</span>
          <h2>다시 만나 반가워요</h2>
          <p className="muted">개인 계정으로 나의 현금흐름을 이어가세요.</p>
          <LoginForm error={error} />
          <p className="login-note">당신의 기록은 개인 계정에 안전하게 보관됩니다.</p>
        </div>
      </section>
    </main>
  );
}

import './login.css';

const MSG: Record<string, string> = { wrong: 'Sai mật khẩu', limit: 'Đợi 1 phút rồi thử lại', config: 'Server chưa có mật khẩu' };

// Plain form POST (works before any JS loads); styled like the Sakuga input and button used in the app.
export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  const err = e ? MSG[e] : undefined;
  return (
    <main className="login">
      <form method="post" action="/api/login" className="login-card">
        <b className="login-brand">art-pulse</b>
        <input className={'login-in' + (err ? ' bad' : '')} name="password" type="password" placeholder="Mật khẩu" aria-label="Mật khẩu"
          autoComplete="current-password" enterKeyHint="go" required autoFocus aria-invalid={!!err} aria-describedby={err ? 'login-err' : undefined} />
        {err && <p id="login-err" role="alert" className="login-err">{err}</p>}
        <button className="login-go">Vào</button>
      </form>
    </main>
  );
}

const MSG: Record<string, string> = { wrong: 'Sai mật khẩu.', limit: 'Thử quá nhiều lần, đợi 1 phút.', config: 'Server chưa cấu hình mật khẩu.' };

export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 16 }}>
      <form method="post" action="/api/login" style={{ display: 'grid', gap: 12, width: '100%', maxWidth: 320 }}>
        <label htmlFor="pw">Mật khẩu</label>
        <input id="pw" name="password" type="password" autoComplete="current-password" required autoFocus
          style={{ minHeight: 44, fontSize: 16, padding: '0 12px', background: '#1f252b', color: 'inherit', border: '1px solid #2c3440', borderRadius: 8 }} />
        {e && MSG[e] && <p role="alert" style={{ color: '#ff9f40', margin: 0 }}>{MSG[e]}</p>}
        <button style={{ minHeight: 44, fontSize: 16, background: '#00e054', color: '#14181c', border: 0, borderRadius: 8, fontWeight: 600 }}>Vào</button>
      </form>
    </main>
  );
}

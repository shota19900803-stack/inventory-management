import { FormEvent, ReactNode, useEffect, useState } from "react";
import { supabaseBrowser } from "../lib/supabase";

type Props = { children: ReactNode };

// Supabaseの再設定リンクはURLハッシュ（#...&type=recovery）で戻ってくる。
// クライアント初期化時にハッシュが消費され、PASSWORD_RECOVERYイベントを
// 取りこぼすことがあるため、初回レンダリング時点でURLを直接判定する。
function isRecoveryUrl(): boolean {
  if (typeof window === "undefined") return false;
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const search = new URLSearchParams(window.location.search);
  return hash.get("type") === "recovery" || search.get("type") === "recovery";
}

export default function AuthGate({ children }: Props) {
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("shota.19900803@gmail.com");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState<boolean>(() => isRecoveryUrl());
  const [passwordUpdated, setPasswordUpdated] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (isRecoveryUrl()) setRecoveryMode(true);
    supabaseBrowser.auth.getSession().then(({ data, error: sessionError }) => {
      if (!mounted) return;
      if (sessionError) setError("ログイン状態を確認できませんでした。ページを再読み込みしてください。");
      setSignedIn(Boolean(data.session));
      setLoading(false);
    });
    const { data: listener } = supabaseBrowser.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        setPasswordUpdated(false);
        setError("");
      }
      setSignedIn(Boolean(session));
      setLoading(false);
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const { error: signInError } = await supabaseBrowser.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) setError("ログインできませんでした。メールアドレスとパスワードを確認してください。");
    setBusy(false);
  }

  async function handlePasswordUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("パスワードは8文字以上で設定してください。");
      return;
    }
    if (password !== confirmPassword) {
      setError("確認用パスワードが一致しません。");
      return;
    }
    setBusy(true);
    const { error: updateError } = await supabaseBrowser.auth.updateUser({ password });
    if (updateError) {
      setError("パスワードを更新できませんでした。メールのリンクが期限切れの場合は、再設定メールをもう一度送ってください。");
    } else {
      setPasswordUpdated(true);
      setRecoveryMode(false);
      setPassword("");
      setConfirmPassword("");
      // URLに残った再設定トークンを消し、新しいパスワードで
      // ログインし直してもらう。
      window.history.replaceState(null, "", window.location.pathname);
      await supabaseBrowser.auth.signOut();
      setSignedIn(false);
    }
    setBusy(false);
  }

  async function handleSignOut() {
    setError("");
    const { error: signOutError } = await supabaseBrowser.auth.signOut();
    if (signOutError) setError("ログアウトできませんでした。もう一度お試しください。");
  }

  if (loading) {
    return <main style={styles.page}><div style={styles.card}>ログイン状態を確認しています…</div></main>;
  }

  if (recoveryMode) {
    return (
      <main style={styles.page}>
        <form onSubmit={handlePasswordUpdate} style={styles.card}>
          <div style={styles.eyebrow}>INVENTORY MANAGEMENT</div>
          <h1 style={styles.title}>新しいパスワードを設定</h1>
          <p style={styles.description}>新しいパスワードを入力してください。8文字以上で設定できます。</p>
          <label style={styles.label} htmlFor="new-password">新しいパスワード</label>
          <input id="new-password" type="password" autoComplete="new-password" required minLength={8} value={password}
            onChange={(event) => setPassword(event.target.value)} style={styles.input} />
          <label style={styles.label} htmlFor="confirm-password">新しいパスワード（確認）</label>
          <input id="confirm-password" type="password" autoComplete="new-password" required minLength={8} value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)} style={styles.input} />
          {error ? <p role="alert" style={styles.error}>{error}</p> : null}
          <button type="submit" disabled={busy} style={styles.button}>{busy ? "更新中…" : "パスワードを更新"}</button>
        </form>
      </main>
    );
  }

  if (!signedIn) {
    return (
      <main style={styles.page}>
        <form onSubmit={handleSubmit} style={styles.card}>
          <div style={styles.eyebrow}>INVENTORY MANAGEMENT</div>
          <h1 style={styles.title}>在庫管理</h1>
          <p style={styles.description}>管理者アカウントでログインしてください。</p>
          <label style={styles.label} htmlFor="login-email">メールアドレス</label>
          <input id="login-email" type="email" autoComplete="username" required value={email}
            onChange={(event) => setEmail(event.target.value)} style={styles.input} />
          <label style={styles.label} htmlFor="login-password">パスワード</label>
          <input id="login-password" type="password" autoComplete="current-password" required value={password}
            onChange={(event) => setPassword(event.target.value)} style={styles.input} />
          {error ? <p role="alert" style={styles.error}>{error}</p> : null}
          {passwordUpdated ? <p role="status" style={styles.success}>パスワードを更新しました。新しいパスワードでログインしてください。</p> : null}
          <button type="submit" disabled={busy} style={styles.button}>{busy ? "ログイン中…" : "ログイン"}</button>
          <p style={styles.note}>パスワードを忘れた場合は、SupabaseのUsers画面から再設定メールを送信してください。</p>
        </form>
      </main>
    );
  }

  return (
    <>
      <div style={styles.sessionBar}>
        <span>管理者ログイン中</span>
        <button type="button" onClick={handleSignOut} style={styles.signOut}>ログアウト</button>
      </div>
      {error ? <p role="alert" style={styles.error}>{error}</p> : null}
      {children}
    </>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: { minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f5f6f8", fontFamily: "Arial, sans-serif" },
  card: { width: "100%", maxWidth: 420, boxSizing: "border-box", padding: 32, borderRadius: 18, background: "#fff", boxShadow: "0 12px 36px rgba(15,23,42,.08)" },
  eyebrow: { fontSize: 11, letterSpacing: 3, fontWeight: 700, color: "#64748b" },
  title: { margin: "12px 0", fontSize: 30, color: "#111827" },
  description: { marginBottom: 26, color: "#64748b", fontSize: 14 },
  label: { display: "block", margin: "16px 0 7px", fontSize: 13, fontWeight: 700, color: "#334155" },
  input: { width: "100%", boxSizing: "border-box", padding: "13px 14px", border: "1px solid #cbd5e1", borderRadius: 9, fontSize: 16 },
  button: { width: "100%", marginTop: 24, padding: 14, border: 0, borderRadius: 9, background: "#111827", color: "#fff", fontSize: 16, fontWeight: 700, cursor: "pointer" },
  error: { color: "#b91c1c", fontSize: 13 },
  success: { color: "#15803d", fontSize: 13 },
  note: { marginTop: 18, color: "#64748b", fontSize: 12, lineHeight: 1.6 },
  sessionBar: { display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, padding: "8px 18px", background: "#f8fafc", color: "#475569", fontSize: 12 },
  signOut: { border: "1px solid #cbd5e1", borderRadius: 7, padding: "6px 10px", background: "#fff", cursor: "pointer" },
};

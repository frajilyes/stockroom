import { useState, type FormEvent } from 'react';
import { ApiError, login, type Session } from './api.ts';

export function LoginForm({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const [email, setEmail] = useState('nikhil.jain@kashvi.example');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await login(email, password));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The API is unreachable');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen narrow">
      <h1>StockRoom</h1>
      <p className="who">Sign in to read live stock.</p>
      <form className="signin" onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="username"
          spellCheck={false}
        />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
        />
        <button type="submit" disabled={busy || !password}>
          {busy ? 'Signing in' : 'Sign in'}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </main>
  );
}

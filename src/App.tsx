import { useState } from 'react';
import './App.css';
import type { Session } from './api.ts';
import { LoginForm } from './LoginForm.tsx';
import { StockScreen } from './StockScreen.tsx';

const STORAGE_KEY = 'stockroom.session';

function readStoredSession(): Session | null {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Session;
  } catch {
    return null;
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(readStoredSession);

  const signIn = (next: Session) => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
  };

  const signOut = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  };

  if (!session) return <LoginForm onSignedIn={signIn} />;
  return <StockScreen session={session} onSignOut={signOut} />;
}

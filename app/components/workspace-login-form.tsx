'use client';

import { useState, type FormEvent } from 'react';
import './workspace-login.css';

export default function WorkspaceLoginForm() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const field = event.currentTarget.elements.namedItem('password') as HTMLInputElement;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/evaluation/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: field.value }),
      });
      if (response.ok) {
        window.location.reload();
        return;
      }
      const data = await response.json();
      setError(data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : '로그인 요청을 확인해 주세요.');
      if (response.status === 401) { field.focus(); field.select(); }
    } catch {
      setError('로그인 요청을 보내지 못했습니다. 다시 시도해 주세요.');
    }
    setBusy(false);
  }

  return <main className="workspace-login">
    <form onSubmit={unlock} method="post" action="/api/evaluation/login" className="workspace-login-form">
      <h1>평가 업무 공간</h1>
      <label htmlFor="workspace-password">비밀번호</label>
      <input id="workspace-password" name="password" type="password" autoComplete="current-password" maxLength={256} required aria-describedby={error ? 'workspace-login-error' : undefined} />
      {error && <p id="workspace-login-error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? '확인 중…' : '입장하기'}</button>
    </form>
  </main>;
}

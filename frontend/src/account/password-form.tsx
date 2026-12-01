import { useState, type FormEvent } from 'react';

import { ErrorBanner } from '@/components/page';
import { errorMessage } from '@/lib/format';
import { accountApi } from './account-api';

export function passwordProblems(password: string, confirmation: string): string | null {
  if (password.length < 12) return 'A nova senha deve ter pelo menos 12 caracteres.';
  if (new Set(password).size < 5) return 'A nova senha é muito repetitiva.';
  if (password !== confirmation) return 'A confirmação não confere com a nova senha.';
  return null;
}

export function PasswordForm({ onChanged, submitLabel = 'Alterar senha' }: { onChanged: () => void | Promise<void>; submitLabel?: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = passwordProblems(next, confirmation);
    if (problem) return setError(problem);
    setSubmitting(true);
    setError('');
    try {
      await accountApi.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirmation('');
      await onChanged();
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível alterar a senha.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="form-stack" onSubmit={(event) => void submit(event)}>
      <ErrorBanner message={error} />
      <label>Senha atual<input type="password" autoComplete="current-password" required value={current} onChange={(event) => setCurrent(event.target.value)} /></label>
      <label>Nova senha<input type="password" autoComplete="new-password" required minLength={12} maxLength={72} value={next} onChange={(event) => setNext(event.target.value)} /></label>
      <label>Confirmar nova senha<input type="password" autoComplete="new-password" required minLength={12} maxLength={72} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      <p className="muted">Mínimo de 12 caracteres. Use uma frase longa e exclusiva. As demais sessões serão encerradas.</p>
      <button className="primary" disabled={submitting}>{submitting ? 'Salvando…' : submitLabel}</button>
    </form>
  );
}

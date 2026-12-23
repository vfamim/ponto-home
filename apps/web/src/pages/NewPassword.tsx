import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { StatusBanner } from '@/components/StatusBanner';
import { Spinner, ui } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';

const MIN_PASSWORD_LENGTH = 8;

export default function NewPasswordPage() {
  const { user, loading, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
    if (password !== repeated) return setError('As duas senhas estão diferentes.');
    setSaving(true);
    setError(null);
    try {
      await updatePassword(password);
      navigate('/admin', { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar. Tente de novo.');
      setSaving(false);
    }
  };

  return (
    <main className="safe-top safe-bottom mx-auto min-h-dvh max-w-md space-y-6 px-5">
      <h1 className={`${ui.title} pt-11`}>Criar nova senha</h1>
      {error && <StatusBanner message={error} type="error" />}
      {loading ? (
        <Spinner />
      ) : user ? (
        <form onSubmit={handleSubmit} noValidate className="space-y-4.5">
          <p className="text-sub">Conta: {user.email}</p>
          <label className="block">
            <span className={ui.label}>Nova senha</span>
            <input type="password" autoComplete="new-password" className={ui.field} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="block">
            <span className={ui.label}>Repita a nova senha</span>
            <input type="password" autoComplete="new-password" className={ui.field} value={repeated} onChange={(e) => setRepeated(e.target.value)} />
          </label>
          <button type="submit" disabled={saving} className={`${ui.primary} min-h-14 w-full text-lg`}>
            {saving ? 'Salvando...' : 'Salvar senha'}
          </button>
        </form>
      ) : (
        <div>
          <p>Este link venceu ou já foi usado.</p>
          <Link to="/login" className={ui.link}>Voltar e pedir outro em "Esqueci minha senha"</Link>
        </div>
      )}
    </main>
  );
}

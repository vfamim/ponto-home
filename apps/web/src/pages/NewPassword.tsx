import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { StatusBanner } from '@/components/StatusBanner';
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

  const input = 'w-full border border-gray-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500 focus:border-transparent';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full">
        <h1 className="text-3xl font-bold text-center mb-8">Criar nova senha</h1>
        {error && <StatusBanner message={error} type="error" />}
        {loading ? (
          <p className="text-center text-gray-600">Carregando...</p>
        ) : user ? (
          <form onSubmit={handleSubmit} noValidate className="bg-white p-8 rounded-xl shadow space-y-6">
            <p className="text-sm text-gray-600">Conta: {user.email}</p>
            <label className="block text-sm font-medium text-gray-700">
              Nova senha
              <input type="password" autoComplete="new-password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              Repita a nova senha
              <input type="password" autoComplete="new-password" className={input} value={repeated} onChange={(e) => setRepeated(e.target.value)} />
            </label>
            <button type="submit" disabled={saving}
              className="w-full bg-green-700 text-white py-3 px-4 rounded-lg hover:bg-green-800 disabled:opacity-60 font-semibold text-lg">
              {saving ? 'Salvando...' : 'Salvar senha'}
            </button>
          </form>
        ) : (
          <div className="bg-white p-8 rounded-xl shadow space-y-4 text-gray-700">
            <p>Este link venceu ou já foi usado.</p>
            <Link to="/login" className="font-semibold text-green-700">Voltar e pedir outro em "Esqueci minha senha"</Link>
          </div>
        )}
      </div>
    </div>
  );
}

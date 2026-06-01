import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { StatusBanner } from '@/components/StatusBanner';
import { useNavigate } from 'react-router-dom';

export default function LoginPage() {
const { signIn, signUp, resetPassword, user } = useAuth();
const navigate = useNavigate();

// Redireciona se já estiver logado
useEffect(() => {
if (user) {
  navigate('/admin', { replace: true });
}
}, [user, navigate]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleForgotPassword = async () => {
    if (!email) {
      setError('Informe email para recuperar senha.');
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await resetPassword(email);
      setSuccess('Email de recuperacao enviado. Confira caixa de entrada.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao recuperar senha';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      if (isSignUp) {
        await signUp(email, password, fullName);
        setSuccess('Conta criada. Se projeto pedir confirmacao, confirme email antes de entrar.');
        return;
      }

      await signIn(email, password);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao fazer login';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full">
        <h1 className="text-3xl font-bold text-center mb-8">Ponto Home</h1>

        {error && <StatusBanner message={error} type="error" />}
        {success && <StatusBanner message={success} type="success" />}

        <div className="bg-white rounded-xl shadow p-2 mb-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(false);
              setError(null);
              setSuccess(null);
            }}
            className={`py-2 rounded-lg font-semibold ${!isSignUp ? 'bg-green-700 text-white' : 'text-gray-700 hover:bg-gray-100'}`}
          >
            Entrar
          </button>

          <button
            type="button"
            onClick={() => {
              setIsSignUp(true);
              setError(null);
              setSuccess(null);
            }}
            className={`py-2 rounded-lg font-semibold ${isSignUp ? 'bg-green-700 text-white' : 'text-gray-700 hover:bg-gray-100'}`}
          >
            Criar conta
          </button>
        </div>

        <form onSubmit={handleSubmit} className="bg-white p-8 rounded-xl shadow space-y-6">
          {isSignUp && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nome completo</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required={isSignUp}
                className="w-full border border-gray-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full border border-gray-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500 focus:border-transparent"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Senha</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full border border-gray-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500 focus:border-transparent"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-green-700 text-white py-3 px-4 rounded-lg hover:bg-green-800 disabled:opacity-60 font-semibold text-lg"
          >
            {loading ? 'Processando...' : isSignUp ? 'Criar conta' : 'Entrar'}
          </button>

          {!isSignUp && (
            <button
              type="button"
              onClick={handleForgotPassword}
              disabled={loading}
              className="w-full text-sm font-semibold text-green-700 hover:text-green-800 disabled:opacity-60"
            >
              Esqueci minha senha
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { StatusBanner } from '@/components/StatusBanner';
import { Icon, ui } from '@/components/ui';
import { Link, useNavigate } from 'react-router-dom';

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
      setError('Informe o e-mail para recuperar a senha.');
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await resetPassword(email);
      setSuccess('E-mail de recuperação enviado. Confira a caixa de entrada.');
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
        setSuccess('Conta criada. Se receber um e-mail de confirmação, confirme antes de entrar.');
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

  const switchMode = () => {
    setIsSignUp(!isSignUp);
    setError(null);
    setSuccess(null);
  };

  return (
    <main className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5">
      <Link to="/" className={`${ui.link} -ml-1.5 self-start`}>
        <Icon name="left" />
        Início
      </Link>
      <div>
        <h1 className={ui.title}>{isSignUp ? 'Criar conta' : 'Entrar'}</h1>
        <p className="mt-1 text-sub">Para quem cuida da casa e da equipe.</p>
      </div>

      {error && <StatusBanner message={error} type="error" />}
      {success && <StatusBanner message={success} type="success" />}

      <form onSubmit={handleSubmit} className="space-y-4.5">
        {isSignUp && (
          <label className="block">
            <span className={ui.label}>Nome completo</span>
            <input type="text" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required className={ui.field} />
          </label>
        )}
        <label className="block">
          <span className={ui.label}>E-mail</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={ui.field} />
        </label>
        <label className="block">
          <span className={ui.label}>Senha</span>
          <input type="password" autoComplete={isSignUp ? 'new-password' : 'current-password'} value={password}
            onChange={(e) => setPassword(e.target.value)} required className={ui.field} />
        </label>
        {!isSignUp && (
          <button type="button" onClick={handleForgotPassword} disabled={loading} className={ui.link}>Esqueci minha senha</button>
        )}
        <button type="submit" disabled={loading} className={`${ui.primary} min-h-14 w-full text-lg`}>
          {loading ? 'Aguarde...' : isSignUp ? 'Criar conta' : 'Entrar'}
        </button>
      </form>

      <p className="mt-auto flex flex-wrap items-center justify-center gap-x-1.5 text-sub">
        {isSignUp ? 'Já tem conta?' : 'Primeira vez aqui?'}
        <button type="button" onClick={switchMode} className={ui.link}>{isSignUp ? 'Entrar na minha conta' : 'Criar conta'}</button>
      </p>
    </main>
  );
}

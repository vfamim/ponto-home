import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import type { User } from '@supabase/supabase-js';

export function useAuth() {
const [user, setUser] = useState<User | null>(null);
const [loading, setLoading] = useState(true);

const mapAuthError = (message: string) => {
  if (message === 'Invalid login credentials') {
    return 'Credenciais invalidas. Confira email/senha ou crie conta.';
  }

  if (message === 'Email not confirmed') {
    return 'Email nao confirmado. Verifique caixa de entrada.';
  }

  if (message === 'User already registered') {
    return 'Usuario ja cadastrado. Faca login.';
  }

  return message;
};

useEffect(() => {
// Check initial session
supabase.auth.getSession().then(({ data: { session } }) => {
setUser(session?.user ?? null);
setLoading(false);
});

// Listen for changes
const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
console.log('Auth state changed:', session?.user?.email, session?.user?.user_metadata?.role);
setUser(session?.user ?? null);
setLoading(false);
});

return () => subscription.unsubscribe();
}, []);

const signIn = async (email: string, password: string) => {
console.log('Tentando login com:', email);
const { error, data } = await supabase.auth.signInWithPassword({ email, password });
if (error) {
  const message = mapAuthError(error.message);
  console.error('Erro no login:', message);
  throw new Error(message);
}
console.log('Login sucesso:', data.user?.email);
};

const resetPassword = async (email: string) => {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/nova-senha`,
  });
  if (error) {
    throw new Error(mapAuthError(error.message));
  }
};

  const signUp = async (email: string, password: string, fullName: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, role: 'boss' } },
    });
    if (error) throw new Error(mapAuthError(error.message));
  };

  const updatePassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error?.code === 'same_password') throw new Error('Escolha uma senha diferente da atual.');
    if (error?.code === 'weak_password') throw new Error('Senha fraca. Use mais caracteres, com letras e números.');
    if (error) throw new Error(mapAuthError(error.message));
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  return { user, loading, signIn, signUp, signOut, resetPassword, updatePassword };
}

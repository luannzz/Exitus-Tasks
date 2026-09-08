import React, { createContext, useContext, useEffect, useState } from 'react';
import { UserProfile } from '../types/index.ts';
import { authService } from '../firebase/authService.ts';

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  signIn: (email: string, pass: string) => Promise<UserProfile>;
  signUp: (name: string, email: string, pass: string) => Promise<UserProfile>;
  signInWithGoogle: () => Promise<UserProfile>;
  signInWithDemoGoogle: (email?: string, name?: string) => Promise<UserProfile>;
  signInAsDemo: () => Promise<UserProfile>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const unsub = authService.onAuthStateChange((currentUser) => {
      setUser(currentUser);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const signIn = async (email: string, pass: string) => {
    const u = await authService.signInWithEmail(email, pass);
    setUser(u);
    return u;
  };

  const signUp = async (name: string, email: string, pass: string) => {
    const u = await authService.signUpWithEmail(name, email, pass);
    setUser(u);
    return u;
  };

  const signInWithGoogle = async () => {
    const u = await authService.signInWithGoogle();
    setUser(u);
    return u;
  };

  const signInWithDemoGoogle = async (email?: string, name?: string) => {
    const u = await authService.signInWithDemoGoogle(email, name);
    setUser(u);
    return u;
  };

  const signInAsDemo = async () => {
    const u = await authService.signInAsDemo();
    setUser(u);
    return u;
  };

  const resetPassword = async (email: string) => {
    await authService.resetPassword(email);
  };

  const signOut = async () => {
    await authService.signOut();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signIn,
        signUp,
        signInWithGoogle,
        signInWithDemoGoogle,
        signInAsDemo,
        resetPassword,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};

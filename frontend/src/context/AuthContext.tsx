import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../services/api';
import { changeLanguage } from '../i18n';
import type { MyProfile } from '../services/userService';

/**
 * Source of truth for the signed-in user (AUTH-08). The cached profile in localStorage
 * is only a fast first paint — it is replaced by GET /auth/me as soon as the app starts,
 * so stale or missing fields (role changes, settings) never linger.
 */
interface AuthContextValue {
  user: MyProfile | null;
  /** True until the first /auth/me answered (or there was no session to check). */
  loading: boolean;
  refreshProfile: () => Promise<MyProfile | null>;
}

const readCachedUser = (): MyProfile | null => {
  try {
    return JSON.parse(localStorage.getItem('user') || 'null');
  } catch {
    return null;
  }
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: false,
  refreshProfile: async () => null,
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<MyProfile | null>(readCachedUser);
  const [loading, setLoading] = useState<boolean>(() => !!localStorage.getItem('user'));

  const refreshProfile = useCallback(async () => {
    if (!localStorage.getItem('user')) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get<MyProfile>('/auth/me');
      localStorage.setItem('user', JSON.stringify(data));
      if (data.language && !localStorage.getItem('language')) {
        changeLanguage(data.language);
      }
      setUser(data);
      return data;
    } catch {
      // 401 → the api interceptor refreshes or logs out; network errors keep the cache
      return readCachedUser();
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProfile();

    const onUnauthorized = () => setUser(null);
    const onProfileUpdated = (e: Event) => setUser((e as CustomEvent).detail ?? readCachedUser());
    // Login happens outside the provider's knowledge: pick the new session up
    const onLogin = () => {
      setUser(readCachedUser());
      refreshProfile();
    };
    window.addEventListener('auth:unauthorized', onUnauthorized);
    window.addEventListener('auth:profile-updated', onProfileUpdated);
    window.addEventListener('auth:login', onLogin);
    return () => {
      window.removeEventListener('auth:unauthorized', onUnauthorized);
      window.removeEventListener('auth:profile-updated', onProfileUpdated);
      window.removeEventListener('auth:login', onLogin);
    };
  }, [refreshProfile]);

  return <AuthContext.Provider value={{ user, loading, refreshProfile }}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);

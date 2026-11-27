import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiClient, setAuthToken } from '../services/apiClient';
import type { UserAccount } from '../types/index';

interface AuthContextValue {
  user: UserAccount | null;
  loading: boolean;
  needsSetup: boolean;
  schoolName: string;
  login: (email: string, password: string) => Promise<void>;
  bootstrapAdmin: (params: {
    name: string;
    email: string;
    password: string;
    includeStarterData: boolean;
  }) => Promise<void>;
  logout: () => void;
  refreshBootstrapStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [schoolName, setSchoolName] = useState("SMK As-Syafi'iyah");

  const refreshBootstrapStatus = useCallback(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const status = await apiClient.getBootstrapStatus();
        setNeedsSetup(status.needsSetup);
        setSchoolName(status.schoolName);
        setLoading(false);
        return;
      } catch {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshBootstrapStatus();
  }, [refreshBootstrapStatus]);

  const login = useCallback(
    async (email: string, password: string) => {
      try {
        const res = await apiClient.login(email, password);
        setAuthToken(res.token);
        setUser(res.user);
        setNeedsSetup(false);
      } catch (err) {
        const typed = err as Error & { payload?: { needsSetup?: boolean } };
        if (typed.payload?.needsSetup) {
          setNeedsSetup(true);
        }
        throw err;
      }
    },
    []
  );

  const bootstrapAdmin = useCallback(
    async (params: {
      name: string;
      email: string;
      password: string;
      includeStarterData: boolean;
    }) => {
      const res = await apiClient.bootstrapAdmin(params);
      setAuthToken(res.token);
      setUser(res.user);
      setNeedsSetup(false);
    },
    []
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        needsSetup,
        schoolName,
        login,
        bootstrapAdmin,
        logout,
        refreshBootstrapStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

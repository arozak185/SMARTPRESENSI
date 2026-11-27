import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiClient, type MasterOverviewResponse } from '../services/apiClient';
import { useAuth } from './useAuth';

interface MasterDataContextValue {
  master: MasterOverviewResponse | null;
  loading: boolean;
  error: string | null;
  refreshMaster: () => Promise<void>;
}

const MasterDataContext = createContext<MasterDataContextValue | null>(null);

export function MasterDataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [master, setMaster] = useState<MasterOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshMaster = useCallback(async () => {
    if (!user) {
      setMaster(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getMasterOverview();
      setMaster(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data referensi sekolah.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshMaster();
  }, [refreshMaster]);

  return (
    <MasterDataContext.Provider value={{ master, loading, error, refreshMaster }}>
      {children}
    </MasterDataContext.Provider>
  );
}

export function useMasterData(): MasterDataContextValue {
  const ctx = useContext(MasterDataContext);
  if (!ctx) throw new Error('useMasterData must be used inside MasterDataProvider');
  return ctx;
}

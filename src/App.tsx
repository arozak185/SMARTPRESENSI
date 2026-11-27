import { useCallback, useEffect, useState } from 'react';
import { AppShell, type NavKey } from './components/AppShell';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { MasterDataProvider } from './hooks/useMasterData';
import { ToastProvider } from './hooks/useToast';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { MasterAcademicPage } from './pages/MasterAcademicPage';
import { PiketOperationsPage } from './pages/PiketOperationsPage';
import { PresensiWajahPage } from './pages/PresensiWajahPage';
import { RecapitulationPage } from './pages/RecapitulationPage';
import { RegistrasiWajahPage } from './pages/RegistrasiWajahPage';
import { ReportsPage } from './pages/ReportsPage';
import { StudentsPage } from './pages/StudentsPage';
import { SystemSettingsPage } from './pages/SystemSettingsPage';
import { UsersAuditBackupPage } from './pages/UsersAuditBackupPage';
import { WaliKelasPage } from './pages/WaliKelasPage';

function isKioskUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.replace(/\/+$/, '');
  const hash = window.location.hash;
  const search = new URLSearchParams(window.location.search);
  return path === '/presensi' || hash === '#/presensi' || search.get('kiosk') === '1';
}

function AuthenticatedApp() {
  const { user, loading } = useAuth();
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [kioskMode, setKioskMode] = useState<boolean>(isKioskUrl);

  useEffect(() => {
    const onPopState = () => {
      setKioskMode(isKioskUrl());
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onPopState);
    };
  }, []);

  useEffect(() => {
    setActiveNav('dashboard');
  }, [user?.id]);

  const openStandaloneKiosk = useCallback(() => {
    window.history.pushState({}, '', '/presensi');
    setKioskMode(true);
  }, []);

  const exitStandaloneKiosk = useCallback(() => {
    window.history.pushState({}, '', '/');
    setKioskMode(false);
  }, []);

  if (kioskMode) {
    return (
      <PresensiWajahPage standalone onExitStandalone={exitStandaloneKiosk} />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-[#1D4ED8] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-slate-600 font-medium">Menyiapkan SMART PRESENSI...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onOpenKiosk={openStandaloneKiosk} />;
  }

  const renderPage = () => {
    switch (activeNav) {
      case 'dashboard':
        return <DashboardPage onNavigate={setActiveNav} onOpenKiosk={openStandaloneKiosk} />;
      case 'students':
        return <StudentsPage />;
      case 'teachers':
        return <MasterAcademicPage key="teachers" initialTab="teachers" />;
      case 'classes':
        return <MasterAcademicPage key="classes" initialTab="classes" />;
      case 'departments':
        return <MasterAcademicPage key="departments" initialTab="departments" />;
      case 'academic-years':
        return <MasterAcademicPage key="academic-years" initialTab="academic-years" />;
      case 'academic-calendars':
        return <MasterAcademicPage key="academic-calendars" initialTab="academic-calendars" />;
      case 'guru-schedules':
        return <MasterAcademicPage key="schedules" initialTab="schedules" />;
      case 'face-registration':
        return <RegistrasiWajahPage />;
      case 'face-attendance':
        return (
          <PresensiWajahPage
            onNavigate={setActiveNav}
            onOpenStandalone={openStandaloneKiosk}
          />
        );
      case 'piket-monitoring':
        return <PiketOperationsPage key="monitoring" initialMode="monitoring" />;
      case 'piket-daily':
        return <PiketOperationsPage key="daily" initialMode="daily" />;
      case 'piket-late':
        return <PiketOperationsPage key="late" initialMode="late" />;
      case 'piket-absent':
        return <PiketOperationsPage key="absent" initialMode="absent" />;
      case 'piket-manual':
        return <PiketOperationsPage key="manual" initialMode="manual" />;
      case 'piket-verification':
        return <PiketOperationsPage key="verification" initialMode="verification" />;
      case 'wali-monitoring':
        return <WaliKelasPage key="monitoring" initialMode="monitoring" />;
      case 'wali-detail':
        return <WaliKelasPage key="detail" initialMode="detail" />;
      case 'wali-problem':
        return <WaliKelasPage key="problem" initialMode="problem" />;
      case 'wali-notes':
        return <WaliKelasPage key="notes" initialMode="notes" />;
      case 'recapitulation':
        return <RecapitulationPage />;
      case 'reports':
        return <ReportsPage />;
      case 'users':
        return <UsersAuditBackupPage key="users" section="users" />;
      case 'audit-logs':
        return <UsersAuditBackupPage key="audit-logs" section="audit-logs" />;
      case 'backup':
        return <UsersAuditBackupPage key="backup" section="backup" />;
      case 'settings':
        return <SystemSettingsPage />;
      default:
        return <DashboardPage onNavigate={setActiveNav} onOpenKiosk={openStandaloneKiosk} />;
    }
  };

  return (
    <MasterDataProvider>
      <AppShell activeNav={activeNav} onSelectNav={setActiveNav}>
        {renderPage()}
      </AppShell>
    </MasterDataProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
    </ToastProvider>
  );
}

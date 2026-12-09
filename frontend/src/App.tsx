import { AnimatePresence, motion } from 'framer-motion';
import { MonthlyBudgetSheet } from './components/budget/MonthlyBudgetSheet';
import { Toast } from './components/common/Toast';
import { BottomNav } from './components/layout/BottomNav';
import { TopBar } from './components/layout/TopBar';
import { WelcomeOnboardingScreen } from './components/onboarding/WelcomeOnboardingScreen';
import { ProfileAvatarSheet } from './components/profile/ProfileAvatarSheet';
import { IosInstallSheet } from './components/pwa/IosInstallSheet';
import { LockScreen } from './components/security/LockScreen';
import { SetupVaultScreen } from './components/security/SetupVaultScreen';
import { EditTransactionSheet } from './components/transactions/EditTransactionSheet';
import { QuickAddSheet } from './components/transactions/QuickAddSheet';
import { AppProvider } from './context/AppContext';
import { useApp, useSecurity } from './context/contextStore';
import { FinanceProvider } from './context/FinanceContext';
import { SecurityProvider } from './context/SecurityContext';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { PocketPage } from './pages/PocketPage';
import { SettingsPage } from './pages/SettingsPage';

function AppShell() {
  const { isConfigured, isLocked } = useSecurity();
  const { activeTab, needsProfileSetup } = useApp();

  if (!isConfigured) {
    return <SetupVaultScreen />;
  }

  if (isLocked) {
    return <LockScreen />;
  }

  if (needsProfileSetup) {
    return <WelcomeOnboardingScreen />;
  }

  return (
    <div className="min-h-[100dvh] w-full max-w-[430px] mx-auto bg-canvas text-ink flex flex-col relative">
      <TopBar />

      <main className="flex-1 px-4 pt-4 main-scroll-pad">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {activeTab === 'home' && <HomePage />}
            {activeTab === 'history' && <HistoryPage />}
            {activeTab === 'pocket' && <PocketPage />}
            {activeTab === 'settings' && <SettingsPage />}
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomNav />
      <QuickAddSheet />
      <EditTransactionSheet />
      <MonthlyBudgetSheet />
      <ProfileAvatarSheet />
      <IosInstallSheet />
      <Toast />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <SecurityProvider>
        <FinanceProvider>
          <AppShell />
        </FinanceProvider>
      </SecurityProvider>
    </AppProvider>
  );
}

export default App;

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { UserPlus, Wallet } from 'lucide-react';
import { APP_NAME } from '../../config/appConfig';
import { useApp, useFinance, type SetMonthlyBudgetInput } from '../../context/contextStore';
import { BrandLogo } from '../common/BrandLogo';
import { BudgetStepCard } from './BudgetStepCard';
import { ProfileStepCard, type ProfileStepResult } from './ProfileStepCard';

type WelcomeStep = 'profile' | 'budget';

/**
 * Shown only when an existing user already has a PIN vault configured
 * (from an earlier build) but has not yet claimed/saved their own profile name.
 */
export function WelcomeOnboardingScreen() {
  const {
    profileAvatar,
    userSubtitle,
    updateUserProfile,
    saveProfileAvatar,
    removeProfileAvatar,
  } = useApp();
  const { currentMonth, metrics, setMonthlyBudget } = useFinance();

  const [step, setStep] = useState<WelcomeStep>('profile');
  const [savedName, setSavedName] = useState('');
  const [pendingProfile, setPendingProfile] = useState<ProfileStepResult | null>(null);

  const handleProfileComplete = (result: ProfileStepResult) => {
    setSavedName(result.name);
    if (result.avatarDataUrl) {
      saveProfileAvatar(result.avatarDataUrl);
    } else {
      removeProfileAvatar();
    }

    if (metrics.budgetConfigured) {
      updateUserProfile({ name: result.name, subtitle: result.subtitle });
      return;
    }

    setPendingProfile(result);
    setStep('budget');
  };

  const commitPendingProfile = () => {
    const profile = pendingProfile;
    if (profile) {
      updateUserProfile({ name: profile.name, subtitle: profile.subtitle });
    }
  };

  const handleBudgetComplete = (budgetInput: SetMonthlyBudgetInput) => {
    commitPendingProfile();
    setMonthlyBudget(currentMonth, budgetInput);
  };

  const handleBudgetSkip = () => {
    commitPendingProfile();
  };

  return (
    <div className="min-h-[100dvh] w-full max-w-[430px] mx-auto bg-canvas text-ink flex flex-col justify-between px-5 py-7 safe-top safe-bottom-dock">
      <div className="flex flex-col items-center text-center pt-2">
        <BrandLogo size={52} />

        <div className="mt-3.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface border border-subtle text-xs font-medium text-ink-muted">
          {step === 'profile' ? (
            <UserPlus className="w-3.5 h-3.5 text-accent" />
          ) : (
            <Wallet className="w-3.5 h-3.5 text-accent" />
          )}
          <span>
            {step === 'profile'
              ? 'Account Setup • Your Profile'
              : 'Account Setup • Monthly Budget'}
          </span>
        </div>

        <h1 className="mt-3 text-xl font-bold tracking-tight">
          {step === 'profile'
            ? `Personalize ${APP_NAME}`
            : `Add Budget, ${savedName.split(' ')[0]}`}
        </h1>

        <p className="mt-1 text-xs sm:text-sm text-ink-muted max-w-[300px]">
          {step === 'profile'
            ? 'Set your own display name and optional avatar photo before continuing.'
            : 'Enter your monthly budget now so your home dashboard calculates accurately.'}
        </p>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center py-4">
        <AnimatePresence mode="wait">
          {step === 'profile' ? (
            <motion.div
              key="welcome-profile"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18 }}
              className="w-full"
            >
              <ProfileStepCard
                initialName={pendingProfile?.name ?? ''}
                initialSubtitle={pendingProfile?.subtitle ?? userSubtitle}
                initialAvatar={pendingProfile?.avatarDataUrl ?? profileAvatar}
                submitLabel={metrics.budgetConfigured ? `Open ${APP_NAME}` : 'Continue to Budget'}
                onComplete={handleProfileComplete}
              />
            </motion.div>
          ) : (
            <motion.div
              key="welcome-budget"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18 }}
              className="w-full"
            >
              <BudgetStepCard
                monthKey={currentMonth}
                submitLabel={`Save & Open ${APP_NAME}`}
                onComplete={handleBudgetComplete}
                onSkip={handleBudgetSkip}
                onBack={() => setStep('profile')}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <p className="text-center text-[11px] text-ink-muted/80">
        You can update your name, photo, or monthly budget anytime later.
      </p>
    </div>
  );
}

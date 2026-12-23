import React from 'react';
import { UserProfile } from '../types';
import { Bell, Moon, Sun } from 'lucide-react';
import { SawaariLogo } from './SawaariLogo';
import { PWAInstallButton } from './PWAInstallUI';

interface PWAInstallProp {
  isInstalled: boolean;
  canPrompt: boolean;
  isIOSSafari: boolean;
  isInAppBrowser: boolean;
  onInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

interface HeaderProps {
  currentUser: UserProfile | null;
  onOpenNotifications: () => void;
  unreadNotifsCount: number;
  onOpenProfile?: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  pwaInstall?: PWAInstallProp;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  onOpenNotifications,
  unreadNotifsCount,
  onOpenProfile,
  isDark,
  onToggleTheme,
  pwaInstall,
}) => {
  return (
    <header className="sticky top-0 z-30 w-full bg-white/95 backdrop-blur-md border-b border-stone-200/80 pt-safe pb-2 px-3.5 shadow-xs transition-all">
      <div className="flex items-center justify-between gap-2 min-h-[48px]">
        
        {/* Brand & Campus Tag */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="dark-logo-plate w-14 h-12 rounded-2xl bg-white border border-stone-200/90 flex items-center justify-center shadow-sm shadow-teal-950/10 overflow-hidden shrink-0">
            <SawaariLogo variant="badge" className="w-full h-full object-contain" />
          </div>

          <div className="min-w-0">
            <h1 className="font-heading font-black text-base text-[#135b57] tracking-tight leading-none">
              Sawaari
            </h1>
            <p className="text-[10px] text-[#135b57]/80 font-semibold leading-tight mt-0.5 truncate">
              Campus Rides, Shared Safely
            </p>
          </div>
        </div>

        {/* Right Tools: Dark Theme Toggle, Install App & Notification Bell */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className={`min-w-[44px] min-h-[44px] rounded-xl transition-all cursor-pointer border active:scale-95 flex items-center justify-center ${
              isDark
                ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-400/35'
                : 'bg-stone-100/90 hover:bg-stone-200/80 text-stone-700 hover:text-indigo-600 border-stone-200/80'
            }`}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {pwaInstall && <PWAInstallButton variant="header" {...pwaInstall} />}

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Safety & Ride Notifications"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-indigo-50/80 hover:bg-indigo-100 text-stone-700 hover:text-indigo-600 transition-all relative cursor-pointer border border-indigo-200/60 active:scale-95 flex items-center justify-center"
            title="Safety & Ride Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifsCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-gradient-to-r from-indigo-600 to-rose-500 text-white text-[9px] font-extrabold rounded-full flex items-center justify-center shadow-xs tabular-nums">
                {unreadNotifsCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};


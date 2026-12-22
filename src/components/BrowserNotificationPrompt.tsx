import React, { useState, useEffect } from 'react';
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  sendLocalBrowserNotification
} from '../utils/browserNotifications';
import { Bell, BellRing, CheckCircle2, AlertCircle, Sparkles, X } from 'lucide-react';

interface BrowserNotificationPromptProps {
  compact?: boolean;
}

export const BrowserNotificationPrompt: React.FC<BrowserNotificationPromptProps> = ({
  compact = false,
}) => {
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [supported, setSupported] = useState<boolean>(true);
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [testSent, setTestSent] = useState<string | null>(null);

  useEffect(() => {
    setSupported(isNotificationSupported());
    setPermission(getNotificationPermission());
    const isDismissed = localStorage.getItem('sawaari_notif_prompt_dismissed') === 'true';
    setDismissed(isDismissed);
  }, []);

  const handleRequest = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);

    if (result === 'granted') {
      sendLocalBrowserNotification('🔔 Sawaari Alerts Activated', {
        body: 'You will receive prompts 15 minutes before your scheduled rides and immediate popups when rides are accepted!',
        soundType: 'accept',
      });
      setTestSent('Permission granted! Alerts active.');
      setTimeout(() => setTestSent(null), 4000);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    localStorage.setItem('sawaari_notif_prompt_dismissed', 'true');
  };

  if (!supported) return null;
  if (dismissed && permission !== 'default' && !compact) return null;

  if (compact) {
    return (
      <div className="flex items-center gap-2 text-xs">
        {permission === 'granted' ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-bold border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Browser Alerts Active</span>
          </span>
        ) : permission === 'denied' ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-100 text-stone-600 font-semibold">
            <AlertCircle className="w-3.5 h-3.5 text-stone-400" />
            <span>Browser Alerts Blocked</span>
          </span>
        ) : (
          <button
            type="button"
            onClick={handleRequest}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-xs transition-colors cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>Enable 15m Departure Alerts</span>
          </button>
        )}
      </div>
    );
  }

  // If permission is already granted, show an unobtrusive control bar
  if (permission === 'granted') {
    return (
      <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2 text-emerald-900 font-medium">
          <div className="p-1.5 bg-emerald-600 text-white rounded-lg">
            <Bell className="w-3.5 h-3.5" />
          </div>
          <div>
            <span className="font-bold">Local Browser Notifications Active: </span>
            <span className="text-emerald-800">15-min departure prompts & ride accept popups enabled</span>
          </div>
        </div>
      </div>
    );
  }

  // If permission is default, display clear call-to-action banner
  return (
    <div className="bg-gradient-to-r from-indigo-50 via-purple-50 to-blue-50 border border-indigo-200 rounded-2xl p-3.5 shadow-2xs relative">
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss banner"
        className="absolute top-2.5 right-2.5 text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <div className="flex items-start gap-3">
        <div className="p-2 bg-indigo-600 text-white rounded-xl shrink-0 mt-0.5 shadow-xs">
          <BellRing className="w-4 h-4 animate-bounce" />
        </div>

        <div className="flex-1 min-w-0 pr-4">
          <h4 className="font-bold text-xs text-indigo-950">
            Never Miss a Ride — Enable Browser Departure Prompts
          </h4>
          <p className="text-[11px] text-stone-600 mt-0.5 leading-relaxed">
            Get prompted 15 minutes before your scheduled departure and receive instant popups when drivers accept your requests.
          </p>

          <div className="flex items-center gap-2 mt-2.5">
            <button
              type="button"
              onClick={handleRequest}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-heading font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Allow Notifications</span>
            </button>

            <button
              type="button"
              onClick={handleDismiss}
              className="px-2.5 py-1.5 text-[11px] font-semibold text-stone-500 hover:text-stone-700 cursor-pointer"
            >
              Maybe Later
            </button>
          </div>
        </div>
      </div>

      {testSent && (
        <div className="mt-2 text-[11px] text-emerald-700 font-bold bg-emerald-100/70 p-1.5 rounded-lg text-center">
          {testSent}
        </div>
      )}
    </div>
  );
};

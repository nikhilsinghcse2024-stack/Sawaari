import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, X, Copy, Check, RefreshCw, CheckCircle2, Smartphone } from 'lucide-react';
import { logAnalyticsEvent } from '../utils/telemetry';

interface SharedPWAProps {
  isInstalled: boolean;
  canPrompt: boolean;
  isIOSSafari: boolean;
  isInAppBrowser: boolean;
  onInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

const ShareIconSVG: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3v12" />
    <path d="M8 7l4-4 4 4" />
    <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
  </svg>
);

export const PWAInstallBanner: React.FC<
  SharedPWAProps & {
    visible: boolean;
    onDismiss: () => void;
  }
> = ({
  visible,
  isInstalled,
  canPrompt,
  isIOSSafari,
  isInAppBrowser,
  onInstall,
  onDismiss,
}) => {
  const [copied, setCopied] = useState(false);

  if (!visible || isInstalled) return null;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      logAnalyticsEvent('pwa_copy_link_clicked', { source: 'in_app_browser_banner' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors in restricted WebViews
    }
  };

  return (
    <div
      role="region"
      aria-label="Install Sawaari app"
      className="mobile-fixed-frame bottom-[74px] z-40 px-3 pb-safe pointer-events-none"
    >
      <div className="pointer-events-auto bg-[#FFE1D6] text-stone-900 border-2 border-stone-900 rounded-2xl p-3 shadow-[3px_3px_0_#1c1917] flex items-start gap-2.5">
        <img
          src="/icons/icon-192.png?v=3"
          alt="Sawaari"
          className="w-11 h-11 rounded-xl border-2 border-stone-900 object-cover shrink-0 bg-[#FFE1D6]"
        />

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-heading font-black text-xs text-stone-900 leading-tight">
                {isInAppBrowser
                  ? 'Open in Chrome or Safari to install Sawaari'
                  : isIOSSafari
                  ? 'Add Sawaari to your iPhone'
                  : 'Install Sawaari'}
              </div>
              <p className="text-[11px] font-medium text-stone-700 leading-snug mt-0.5">
                {isInAppBrowser ? (
                  'In-app browsers block home screen installs. Copy this link and open it in Chrome or Safari.'
                ) : isIOSSafari ? (
                  <span className="inline-flex items-center flex-wrap gap-1">
                    <span>Tap the</span>
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-white border border-stone-900 rounded-md font-bold text-stone-900 text-[10px]">
                      <ShareIconSVG className="w-3 h-3 text-[#0f766e]" />
                      Share
                    </span>
                    <span>button, then <strong>Add to Home Screen</strong>.</span>
                  </span>
                ) : (
                  'Install Sawaari for faster rides. No app store needed.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss install banner"
              className="w-6 h-6 rounded-full bg-white/80 hover:bg-white border border-stone-900 flex items-center justify-center shrink-0 cursor-pointer text-stone-900"
            >
              <X className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>

          {canPrompt && (
            <button
              type="button"
              onClick={onInstall}
              className="w-full min-h-[38px] px-3 py-1.5 bg-[#17BFB6] hover:bg-[#14a9a1] text-stone-950 font-heading font-black text-xs rounded-xl border-2 border-stone-900 shadow-[2px_2px_0_#1c1917] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Install Sawaari</span>
            </button>
          )}

          {isInAppBrowser && (
            <button
              type="button"
              onClick={handleCopyLink}
              className="w-full min-h-[38px] px-3 py-1.5 bg-[#17BFB6] hover:bg-[#14a9a1] text-stone-950 font-heading font-black text-xs rounded-xl border-2 border-stone-900 shadow-[2px_2px_0_#1c1917] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Link copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC<
  SharedPWAProps & {
    variant?: 'home' | 'profile' | 'header';
  }
> = ({
  isInstalled,
  canPrompt,
  isIOSSafari,
  isInAppBrowser,
  onInstall,
  variant = 'home',
}) => {
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (canPrompt) {
      onInstall();
    } else {
      logAnalyticsEvent('pwa_install_clicked', {
        source: variant,
        mode: isInAppBrowser
          ? 'in_app_guide'
          : isIOSSafari
          ? 'ios_guide'
          : 'browser_menu_guide',
      });
      setShowGuide(true);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      logAnalyticsEvent('pwa_copy_link_clicked', { source: `${variant}_guide` });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install Sawaari app"
          title="Install Sawaari app"
          className="min-w-[44px] min-h-[44px] rounded-xl bg-[#17BFB6] hover:bg-[#14a9a1] text-stone-950 transition-all cursor-pointer border-2 border-stone-900 shadow-[2px_2px_0_#1c1917] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none flex items-center justify-center shrink-0"
        >
          <Download className="w-4 h-4 stroke-[2.5]" />
        </button>
      ) : variant === 'home' ? (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#FFE1D6] hover:bg-[#ffd6c7] text-stone-900 rounded-2xl border-2 border-stone-900 shadow-[3px_3px_0_#1c1917] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0_#1c1917] transition-all flex items-center justify-between gap-2 cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/icons/icon-192.png?v=3"
              alt=""
              className="w-8 h-8 rounded-lg border border-stone-900 object-cover shrink-0 bg-[#FFE1D6]"
            />
            <div className="text-left min-w-0">
              <div className="font-heading font-black text-xs text-stone-900 leading-tight truncate">
                Install Sawaari
              </div>
              <div className="text-[10px] font-medium text-stone-700 truncate">
                Faster rides. No app store needed.
              </div>
            </div>
          </div>
          <span className="px-2.5 py-1 bg-[#17BFB6] text-stone-950 font-heading font-black text-[11px] rounded-xl border-2 border-stone-900 shrink-0 flex items-center gap-1">
            <Download className="w-3 h-3 stroke-[2.5]" />
            <span>Install</span>
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[44px] py-2.5 px-4 bg-[#17BFB6] hover:bg-[#14a9a1] text-stone-950 font-heading font-black text-xs rounded-2xl border-2 border-stone-900 shadow-[3px_3px_0_#1c1917] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center gap-2 cursor-pointer"
        >
          <Smartphone className="w-4 h-4 stroke-[2.5]" />
          <span>Install Sawaari</span>
        </button>
      )}

      {showGuide && typeof document !== 'undefined' && createPortal(
        <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFE1D6] text-stone-900 border-2 border-stone-900 rounded-3xl p-5 max-w-sm w-full shadow-[5px_5px_0_#1c1917] space-y-3.5 text-center">
            <img
              src="/icons/icon-192.png?v=3"
              alt="Sawaari"
              className="w-16 h-16 rounded-2xl border-2 border-stone-900 mx-auto bg-[#FFE1D6]"
            />
            <h3 className="font-heading font-black text-base text-stone-900">
              {isInAppBrowser
                ? 'Open in Chrome or Safari'
                : isIOSSafari
                ? 'Install Sawaari on iPhone'
                : 'Install Sawaari App'}
            </h3>

            {isInAppBrowser ? (
              <>
                <p className="text-xs text-stone-700 leading-relaxed font-medium">
                  In-app browsers (Instagram, WhatsApp, Facebook) cannot install apps directly. Copy this link and open it in Chrome or Safari to install Sawaari.
                </p>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full min-h-[42px] bg-[#17BFB6] hover:bg-[#14a9a1] text-stone-950 font-heading font-black text-xs rounded-xl border-2 border-stone-900 shadow-[2px_2px_0_#1c1917] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Link copied!' : 'Copy link'}</span>
                </button>
              </>
            ) : isIOSSafari ? (
              <div className="bg-white border-2 border-stone-900 rounded-2xl p-3.5 text-left space-y-2.5 text-xs font-medium text-stone-800">
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#17BFB6] border border-stone-900 font-black text-[11px] flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="inline-flex items-center gap-1 flex-wrap">
                    Tap the{' '}
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-stone-100 border border-stone-900 rounded-md font-bold text-[11px]">
                      <ShareIconSVG className="w-3.5 h-3.5 text-[#0f766e]" />
                      Share
                    </span>{' '}
                    button in Safari.
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#17BFB6] border border-stone-900 font-black text-[11px] flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="bg-white border-2 border-stone-900 rounded-2xl p-3.5 text-left space-y-2 text-xs font-medium text-stone-800">
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#17BFB6] border border-stone-900 font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      <strong>Android Chrome:</strong> Open the menu (<strong>⋮</strong>) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#17BFB6] border border-stone-900 font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      <strong>iPhone Safari:</strong> Tap
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-stone-100 border border-stone-900 rounded-md font-bold text-[10px]">
                        <ShareIconSVG className="w-3 h-3 text-[#0f766e]" />
                        Share
                      </span>
                      → <strong>Add to Home Screen</strong>.
                    </span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#17BFB6] border border-stone-900 font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      <strong>Desktop Chrome/Edge:</strong> Click the install icon in the address bar.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full min-h-[42px] bg-[#17BFB6] hover:bg-[#14a9a1] text-stone-950 font-heading font-black text-xs rounded-xl border-2 border-stone-900 shadow-[2px_2px_0_#1c1917] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Link copied!' : 'Copy app link'}</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[40px] bg-white hover:bg-stone-50 text-stone-900 font-heading font-bold text-xs rounded-xl border-2 border-stone-900 cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

export const PWAUpdateToast: React.FC<{
  visible: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}> = ({ visible, onUpdate, onDismiss }) => {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="mobile-fixed-frame top-3 z-50 px-3 pt-safe pointer-events-none"
    >
      <div className="pointer-events-auto bg-stone-900 text-white border-2 border-[#17BFB6] rounded-2xl px-3 py-2.5 shadow-xl flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onUpdate}
          className="flex-1 flex items-center gap-2 text-left text-xs font-bold cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 text-[#17BFB6] shrink-0" />
          <span>New version available. Tap to update</span>
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss update notification"
          className="p-1 text-stone-400 hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const PWAInstalledToast: React.FC<{ visible: boolean }> = ({ visible }) => {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="mobile-fixed-frame top-3 z-50 px-3 pt-safe pointer-events-none flex justify-center"
    >
      <div className="bg-[#17BFB6] text-stone-950 border-2 border-stone-900 rounded-full px-4 py-2 shadow-[2px_2px_0_#1c1917] flex items-center gap-1.5 text-xs font-heading font-black">
        <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
        <span>Sawaari installed</span>
      </div>
    </div>
  );
};

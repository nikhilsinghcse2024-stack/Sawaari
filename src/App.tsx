import React, { useState, useEffect } from 'react';
import { UserProfile, Ride, NavigationTab, AppNotification } from './types';
import { api, testConnection } from './api';
import { Header } from './components/Header';
import { Navigation } from './components/Navigation';
import { HomeView } from './views/HomeView';
import { SearchView } from './views/SearchView';
import { PublishRideView } from './views/PublishRideView';
import { MyRidesView } from './views/MyRidesView';
import { ProfileView } from './views/ProfileView';
import { RideDetailsModal } from './components/RideDetailsModal';
import { ManageRideModal } from './components/ManageRideModal';
import { ChatModal } from './components/ChatModal';
import { RatingModal } from './components/RatingModal';
import { SafetyToolsModal } from './components/SafetyToolsModal';
import { AuthModal } from './components/AuthModal';
import { RideAcceptedPopup } from './components/RideAcceptedPopup';
import { DepartureReminderPopup } from './components/DepartureReminderPopup';
import { sendLocalBrowserNotification } from './utils/browserNotifications';
import { isEmbeddedWebView } from './utils/platform';
import { SawaariLogo } from './components/SawaariLogo';
import { OfflineBanner } from './components/OfflineBanner';
import { usePWAInstall } from './hooks/usePWAInstall';
import { registerServiceWorker, SWUpdateController } from './utils/registerSW';
import {
  PWAInstallBanner,
  PWAUpdateToast,
  PWAInstalledToast,
} from './components/PWAInstallUI';
import {
  subscribeQuotaExceeded,
  setTelemetryContext,
  logAnalyticsEvent,
  getDevQuotaSummary,
} from './utils/telemetry';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default function App() {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [firebaseUserUid, setFirebaseUserUid] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [activeTab, setActiveTab] = useState<NavigationTab>('home');
  const [rides, setRides] = useState<Ride[]>([]);

  // Modals state
  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const [manageRideId, setManageRideId] = useState<string | null>(null);
  const [chatConfig, setChatConfig] = useState<{
    rideId: string;
    partnerId: string;
    partnerName: string;
  } | null>(null);
  const [ratingConfig, setRatingConfig] = useState<{
    rideId: string;
    toUserId: string;
    toUserName: string;
    toUserRole: string;
  } | null>(null);
  const [safetyModal, setSafetyModal] = useState<{
    isOpen: boolean;
    tab: 'notifications' | 'report' | 'block';
    rideId?: string;
    userId?: string;
  }>({ isOpen: false, tab: 'notifications' });

  // Pop-up notifications state
  const [acceptedPopupData, setAcceptedPopupData] = useState<{
    ride: Ride;
    driver: UserProfile;
    seatsBooked?: number;
    notificationId?: string;
  } | null>(null);
  const [departureReminderRide, setDepartureReminderRide] = useState<Ride | null>(null);

  // Search prefill state from shortcut commute cards
  const [searchPrefill, setSearchPrefill] = useState<{ from?: string; to?: string } | null>(null);

  // Unread notifications & pending requests count
  const [unreadNotifsCount, setUnreadNotifsCount] = useState(0);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);

  // PWA install & service worker update state
  const pwa = usePWAInstall();
  const [swUpdate, setSwUpdate] = useState<SWUpdateController | null>(null);
  const [swUpdateDismissed, setSwUpdateDismissed] = useState(false);

  // Quota protection & dev-only read/write monitor
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [showDevQuota, setShowDevQuota] = useState(false);
  const [devQuota, setDevQuota] = useState(() => getDevQuotaSummary());

  // Minimum 3-second opening preview splash screen
  useEffect(() => {
    const timer = window.setTimeout(() => setSplashDone(true), 3000);
    return () => window.clearTimeout(timer);
  }, []);

  // Dark / Light theme state persisted in localStorage
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem('sawaari_theme') === 'dark' ||
        document.documentElement.classList.contains('dark')
      );
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('sawaari_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#0b1120' : '#17BFB6');
    }
  }, [isDark]);

  const handleToggleTheme = () => setIsDark((prev) => !prev);

  // Telemetry screen/user context & quota-exceeded listener
  useEffect(() => {
    setTelemetryContext({ screen: activeTab, uid: currentUser?.id || null });
    logAnalyticsEvent('screen_view', { screen: activeTab });
  }, [activeTab, currentUser?.id]);

  useEffect(() => {
    const unsubQuota = subscribeQuotaExceeded((active) => setQuotaExceeded(active));
    return unsubQuota;
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV || !showDevQuota) return;
    setDevQuota(getDevQuotaSummary());
    const t = setInterval(() => setDevQuota(getDevQuotaSummary()), 2000);
    return () => clearInterval(t);
  }, [showDevQuota]);

  // 1. Initial Boot: Validate Firestore connection & Restore Verified Session (HttpOnly cookie or Firebase Auth)
  useEffect(() => {
    testConnection().catch(() => {});

    let cancelled = false;

    // Only check redirect result outside embedded WebViews
    if (!isEmbeddedWebView()) {
      api.handleRedirectResult().then((res) => {
        if (!cancelled && res?.user) {
          setCurrentUser(res.user);
        }
      }).catch((err) => {
        console.error('Redirect result error:', err);
      });
    }

    // Subscribe to Firebase Auth state & fall back to server HttpOnly session cookie (used by Median.co APKs)
    const unsubscribeAuth = api.onAuthChanged(async (firebaseUser) => {
      if (!cancelled) {
        setFirebaseUserUid(firebaseUser?.uid || null);
      }
      if (!firebaseUser) {
        const sessionUser = await api.getSessionUser();
        if (!cancelled) {
          setCurrentUser(sessionUser);
          setAuthChecked(true);
        }
        return;
      }

      try {
        let profile = await api.getUser(firebaseUser.uid).catch(() => null);

        if (!profile && firebaseUser.email) {
          profile = await api.checkAndMigrateLocalData(firebaseUser.uid, firebaseUser.email);
        }

        if (firebaseUser.email) {
          const ensured = await api.ensureUserAndPublicProfile(
            firebaseUser.uid,
            firebaseUser.email,
            firebaseUser.displayName,
            firebaseUser.photoURL
          );
          if (!profile && ensured) {
            profile = ensured;
          }
        }

        if (!profile) {
          profile = await api.getSessionUser();
        }

        if (!cancelled) {
          setCurrentUser(profile || null);
        }
      } catch (err) {
        console.error('Failed to load user profile:', err);
        if (!cancelled) {
          setCurrentUser(null);
        }
      } finally {
        if (!cancelled) {
          setAuthChecked(true);
        }
      }
    });

    // Check URL Hash for shared ride
    const hash = window.location.hash;
    if (hash.startsWith('#ride-')) {
      const id = hash.replace('#ride-', '');
      setSelectedRideId(id);
    }

    // Register service worker in production after window.load
    registerServiceWorker((controller) => {
      setSwUpdate(controller);
      setSwUpdateDismissed(false);
    });

    return () => {
      cancelled = true;
      unsubscribeAuth();
    };
  }, []);

  // 2. Real-Time Rides Synchronization (Firestore for Firebase users, Express API for server-session users)
  useEffect(() => {
    if (!authChecked || (!firebaseUserUid && !currentUser?.id)) {
      setRides([]);
      return;
    }
    const unsubscribeRides = api.listenToRides((allRides) => {
      setRides(allRides);
    });
    return () => unsubscribeRides();
  }, [authChecked, firebaseUserUid, currentUser?.id]);

  // 3. Real-Time Profile Updates
  useEffect(() => {
    if (!currentUser?.id) return;
    const unsubscribeProfile = api.listenToUserProfile(currentUser.id, (freshUser) => {
      if (freshUser) {
        setCurrentUser(freshUser);
      }
    });
    return () => unsubscribeProfile();
  }, [currentUser?.id, firebaseUserUid]);

  // 4. Real-Time Notifications & Pending Request Alerts
  useEffect(() => {
    if (!currentUser?.id) {
      setUnreadNotifsCount(0);
      setPendingRequestsCount(0);
      return;
    }

    const unsubscribeNotifs = api.listenToNotifications(currentUser.id, async (notifs: AppNotification[]) => {
      const unread = notifs.filter((n) => !n.read).length;
      setUnreadNotifsCount(unread);

      // Check for unread 'booking_accepted' notification to trigger pop up
      const acceptedNotif = notifs.find((n) => n.type === 'booking_accepted' && !n.read);
      if (acceptedNotif && acceptedNotif.rideId) {
        const seenKey = `sawaari_seen_popup_${currentUser.id}_${acceptedNotif.id}`;
        if (!sessionStorage.getItem(seenKey)) {
          sessionStorage.setItem(seenKey, 'true');
          try {
            const rideData = await api.getRide(acceptedNotif.rideId);
            if (rideData && rideData.ride) {
              sendLocalBrowserNotification('Ride Request Accepted! 🎉', {
                body: `${rideData.ride.driver.name} accepted your ride to ${rideData.ride.toLocation.name}!`,
                soundType: 'accept',
                onClick: () => setSelectedRideId(acceptedNotif.rideId!),
              });

              setAcceptedPopupData({
                ride: rideData.ride,
                driver: rideData.ride.driver,
                notificationId: acceptedNotif.id,
              });
            }
          } catch (e) {
            console.error('Failed to load ride for accept popup:', e);
          }
        }
      }
    });

    // Check pending requests for driver's rides
    const checkDriverPending = async () => {
      try {
        const myRides = await api.getMyRides(currentUser.id);
        let pendingTotal = 0;
        for (const r of myRides.driver.upcoming) {
          const bks = await api.getRideBookings(r.id, currentUser.id);
          pendingTotal += bks.pendingRequests.length;
        }
        setPendingRequestsCount(pendingTotal);

        // Check for rides departing within 15 minutes
        const allUpcomingRides = [
          ...myRides.driver.upcoming,
          ...myRides.passenger.upcoming.map((p) => p.ride),
        ];
        const now = Date.now();
        const fifteenMinMs = 15 * 60 * 1000;

        for (const r of allUpcomingRides) {
          const depMs = new Date(r.departureTime).getTime();
          const diffMs = depMs - now;

          if (diffMs > 0 && diffMs <= fifteenMinMs) {
            const alertKey = `sawaari_departure_15m_${currentUser.id}_${r.id}`;
            if (!sessionStorage.getItem(alertKey)) {
              sessionStorage.setItem(alertKey, 'true');
              setDepartureReminderRide(r);
              sendLocalBrowserNotification('⏰ Ride Departing in 15 Minutes!', {
                body: `Your scheduled ride from ${r.fromLocation.name} to ${r.toLocation.name} departs at ${new Date(r.departureTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
                soundType: 'reminder',
                onClick: () => setSelectedRideId(r.id),
              });
              break;
            }
          }
        }
      } catch {
        // ignore
      }
    };

    checkDriverPending();
    const interval = setInterval(checkDriverPending, 60000);

    return () => {
      unsubscribeNotifs();
      clearInterval(interval);
    };
  }, [currentUser?.id]);

  const handleAuthSuccess = (u: UserProfile) => {
    setCurrentUser(u);
    setActiveTab('home');
  };

  const handleLogout = async () => {
    await api.logout();
    setFirebaseUserUid(null);
    setCurrentUser(null);
    setRides([]);
    setActiveTab('home');
  };

  const handleRidePublished = async (newRide: Ride) => {
    setRides((prev) => [newRide, ...prev.filter((r) => r.id !== newRide.id)]);
  };

  // Android back button handling: close inner modal or return to Home tab instead of exiting app
  const hasOpenOverlay = Boolean(
    selectedRideId ||
      manageRideId ||
      chatConfig ||
      ratingConfig ||
      safetyModal.isOpen ||
      acceptedPopupData ||
      departureReminderRide
  );
  const isAtInnerState = hasOpenOverlay || activeTab !== 'home';

  useEffect(() => {
    if (!currentUser || !isAtInnerState) return;
    try {
      const currentState = window.history.state as { sawaariNav?: boolean } | null;
      if (!currentState?.sawaariNav) {
        window.history.pushState({ sawaariNav: true }, '');
      }
    } catch {
      // ignore history errors
    }
  }, [currentUser, isAtInnerState, activeTab, selectedRideId, manageRideId, chatConfig, ratingConfig, safetyModal.isOpen]);

  useEffect(() => {
    if (!currentUser) return;
    const handlePopState = () => {
      if (chatConfig) {
        setChatConfig(null);
      } else if (ratingConfig) {
        setRatingConfig(null);
      } else if (safetyModal.isOpen) {
        setSafetyModal({ isOpen: false, tab: 'notifications' });
      } else if (manageRideId) {
        setManageRideId(null);
      } else if (selectedRideId) {
        setSelectedRideId(null);
      } else if (acceptedPopupData) {
        setAcceptedPopupData(null);
      } else if (departureReminderRide) {
        setDepartureReminderRide(null);
      } else if (activeTab !== 'home') {
        setActiveTab('home');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [
    currentUser,
    activeTab,
    selectedRideId,
    manageRideId,
    chatConfig,
    ratingConfig,
    safetyModal.isOpen,
    acceptedPopupData,
    departureReminderRide,
  ]);

  const pwaInstallProps = {
    isInstalled: pwa.isInstalled,
    canPrompt: pwa.canPrompt,
    isIOSSafari: pwa.isIOSSafari,
    isInAppBrowser: pwa.isInAppBrowser,
    onInstall: pwa.promptInstall,
  };

  if (!authChecked || !splashDone) {
    return (
      <div className="min-h-dvh bg-[#FEE2D7] dark:bg-slate-950">
        <div className="mobile-shell bg-[#FEE2D7] dark:bg-slate-950 flex flex-col items-center justify-between pt-safe pb-safe">
          <div className="flex-1 w-full flex items-center justify-center px-0">
            <img
              src="/assets/aistudio/23-12-2026_23_11_512222222.png_d35f2f25_2K_1ab76757.png"
              alt="Sawaari - Ride together. Save together."
              className="w-full max-w-[430px] h-auto max-h-[82dvh] object-contain select-none dark:rounded-3xl dark:px-3"
            />
          </div>
          <div className="text-center space-y-1.5 pb-6 px-4 shrink-0">
            <p className="text-[11px] font-bold text-[#135b57] dark:text-teal-300 uppercase tracking-widest">
              Sharda University Agra
            </p>
            <div className="flex items-center justify-center gap-2 text-xs text-stone-700 dark:text-slate-300">
              <div className="w-3.5 h-3.5 border-2 border-[#17BFB6] border-t-transparent rounded-full animate-spin" />
              <span>Connecting campus rides...</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="min-h-dvh bg-stone-100 dark:bg-slate-950">
        <div className="mobile-shell bg-fun-theme">
          <AuthModal onSuccess={handleAuthSuccess} />
        </div>
      </div>
    );
  }

  if (quotaExceeded) {
    return (
      <div className="min-h-dvh bg-stone-100 dark:bg-slate-950">
        <div className="mobile-shell bg-fun-theme items-center justify-center p-5">
          <div className="bg-white/95 rounded-3xl p-6 max-w-sm w-full border border-amber-200 shadow-xl text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="font-heading font-extrabold text-base text-stone-900">
              Sawaari is very busy right now
            </h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              We have temporarily reached today&apos;s campus traffic limit on our free server. Please try again in a little while.
            </p>
            <button
              type="button"
              onClick={() => setQuotaExceeded(false)}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-bold text-xs rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Try again</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-stone-100 dark:bg-slate-950">
      <div className="mobile-shell bg-fun-theme text-stone-800 antialiased selection:bg-indigo-200 selection:text-indigo-950">
        <OfflineBanner />
        {/* Top Header */}
        <Header
          currentUser={currentUser}
          onOpenNotifications={() => setSafetyModal({ isOpen: true, tab: 'notifications' })}
          unreadNotifsCount={unreadNotifsCount}
          onOpenProfile={() => setActiveTab('profile')}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          pwaInstall={pwaInstallProps}
        />

        {/* Main Container */}
        <main className="flex-1 w-full px-3.5 pt-3 pb-24">
        {/* Tab 1: Home Feed */}
        {activeTab === 'home' && (
          <HomeView
            currentUser={currentUser}
            rides={rides}
            onSelectRide={(r) => setSelectedRideId(r.id)}
            onNavigateTab={(t, prefill) => {
              if (prefill) {
                setSearchPrefill(prefill);
              }
              setActiveTab(t);
            }}
          />
        )}

        {/* Tab 2: Find / Search Rides */}
        {activeTab === 'search' && (
          <SearchView
            currentUser={currentUser}
            onSelectRide={(r) => setSelectedRideId(r.id)}
            onNavigatePublish={() => setActiveTab('publish')}
            prefillLocations={searchPrefill}
            onClearPrefill={() => setSearchPrefill(null)}
          />
        )}

        {/* Tab 3: Publish a Ride */}
        {activeTab === 'publish' && (
          <PublishRideView
            currentUser={currentUser}
            onRidePublished={handleRidePublished}
            onNavigateTab={(t) => setActiveTab(t)}
          />
        )}

        {/* Tab 4: My Rides */}
        {activeTab === 'my-rides' && (
          <MyRidesView
            currentUser={currentUser}
            onOpenRideDetails={(id) => setSelectedRideId(id)}
            onOpenManageRide={(id) => setManageRideId(id)}
            onOpenChat={(rideId, partnerId, partnerName) =>
              setChatConfig({ rideId, partnerId, partnerName })
            }
            onOpenRating={(rideId, toUserId, toUserName, toUserRole) =>
              setRatingConfig({ rideId, toUserId, toUserName, toUserRole })
            }
            onNavigatePublish={() => setActiveTab('publish')}
          />
        )}

        {/* Tab 5: Profile */}
        {activeTab === 'profile' && (
          <ProfileView
            currentUser={currentUser}
            onOpenSafetyTools={(tab) => setSafetyModal({ isOpen: true, tab })}
            onUserUpdated={(u) => {
              setCurrentUser(u);
            }}
            onLogout={handleLogout}
            pwaInstall={pwaInstallProps}
          />
        )}
      </main>

      {/* Bottom Navigation */}
      <Navigation
        activeTab={activeTab}
        onChangeTab={(t) => setActiveTab(t)}
        pendingRequestsCount={pendingRequestsCount}
      />

      {/* PWA Install Banner (signed-in users only, hidden when installed or dismissed for 7d) */}
      <PWAInstallBanner
        visible={pwa.shouldShowBanner && !hasOpenOverlay}
        onDismiss={pwa.dismissBanner}
        {...pwaInstallProps}
      />

      {/* PWA Update Toast (never auto-reloads) */}
      <PWAUpdateToast
        visible={Boolean(swUpdate) && !swUpdateDismissed}
        onUpdate={() => swUpdate?.applyUpdate()}
        onDismiss={() => setSwUpdateDismissed(true)}
      />

      {/* PWA Installed Confirmation */}
      <PWAInstalledToast visible={pwa.justInstalled} />

      {/* MODAL 1: Ride Details & Route Map Modal */}
      {selectedRideId && (
        <RideDetailsModal
          rideId={selectedRideId}
          currentUser={currentUser}
          onClose={() => setSelectedRideId(null)}
          onOpenChat={(rideId, partnerId, partnerName) => {
            setSelectedRideId(null);
            setChatConfig({ rideId, partnerId, partnerName });
          }}
          onOpenRating={(rideId, toUserId, toUserName, toUserRole) => {
            setSelectedRideId(null);
            setRatingConfig({ rideId, toUserId, toUserName, toUserRole });
          }}
          onOpenReport={(rideId, reportedUserId) => {
            setSelectedRideId(null);
            setSafetyModal({
              isOpen: true,
              tab: 'report',
              rideId,
              userId: reportedUserId,
            });
          }}
          onManageRide={(rideId) => {
            setSelectedRideId(null);
            setManageRideId(rideId);
          }}
        />
      )}

      {/* MODAL 2: Driver's Dedicated Manage Ride Screen */}
      {manageRideId && (
        <ManageRideModal
          rideId={manageRideId}
          driverUser={currentUser}
          onClose={() => setManageRideId(null)}
          onOpenChat={(rideId, partnerId, partnerName) => {
            setManageRideId(null);
            setChatConfig({ rideId, partnerId, partnerName });
          }}
          onOpenRating={(rideId, toUserId, toUserName, toUserRole) => {
            setRatingConfig({ rideId, toUserId, toUserName, toUserRole });
          }}
          onRideCompleted={async () => {
            if (currentUser?.id) {
              const all = await api.getRides().catch(() => rides);
              setRides(all);
              const me = await api.getUser(currentUser.id).catch(() => null);
              if (me) setCurrentUser(me);
            }
          }}
        />
      )}

      {/* MODAL 3: In-App Chat Modal */}
      {chatConfig && (
        <ChatModal
          rideId={chatConfig.rideId}
          currentUser={currentUser}
          partnerId={chatConfig.partnerId}
          partnerName={chatConfig.partnerName}
          onClose={() => setChatConfig(null)}
        />
      )}

      {/* MODAL 4: Mutual Post-Ride Rating Modal */}
      {ratingConfig && (
        <RatingModal
          rideId={ratingConfig.rideId}
          fromUserId={currentUser.id}
          toUserId={ratingConfig.toUserId}
          toUserName={ratingConfig.toUserName}
          toUserRole={ratingConfig.toUserRole}
          onClose={() => setRatingConfig(null)}
          onSuccess={async () => {
            if (currentUser?.id) {
              const me = await api.getUser(currentUser.id).catch(() => null);
              if (me) setCurrentUser(me);
              const allRides = await api.getRides().catch(() => rides);
              setRides(allRides);
            }
          }}
        />
      )}

      {/* MODAL 5: Working Safety Tools */}
      {safetyModal.isOpen && (
        <SafetyToolsModal
          initialTab={safetyModal.tab}
          currentUser={currentUser}
          onClose={() => setSafetyModal({ isOpen: false, tab: 'notifications' })}
          prefilledRideId={safetyModal.rideId}
          prefilledReportedUserId={safetyModal.userId}
        />
      )}

      {/* MODAL 6: Pop Up Notification on Ride Accept */}
      {acceptedPopupData && (
        <RideAcceptedPopup
          ride={acceptedPopupData.ride}
          driver={acceptedPopupData.driver}
          seatsBooked={acceptedPopupData.seatsBooked || 1}
          onClose={() => {
            if (acceptedPopupData.notificationId) {
              api.markNotificationAsRead(acceptedPopupData.notificationId).catch(() => {});
            }
            setAcceptedPopupData(null);
          }}
          onOpenChat={(rideId, driverId, driverName) => {
            if (acceptedPopupData.notificationId) {
              api.markNotificationAsRead(acceptedPopupData.notificationId).catch(() => {});
            }
            setAcceptedPopupData(null);
            setChatConfig({ rideId, partnerId: driverId, partnerName: driverName });
          }}
          onOpenRideDetails={(rideId) => {
            if (acceptedPopupData.notificationId) {
              api.markNotificationAsRead(acceptedPopupData.notificationId).catch(() => {});
            }
            setAcceptedPopupData(null);
            setSelectedRideId(rideId);
          }}
        />
      )}

      {/* MODAL 7: 15-Minute Scheduled Departure Reminder Alert */}
      {departureReminderRide && currentUser && (
        <DepartureReminderPopup
          ride={departureReminderRide}
          currentUser={currentUser}
          onClose={() => setDepartureReminderRide(null)}
          onOpenRideDetails={(rideId) => {
            setDepartureReminderRide(null);
            setSelectedRideId(rideId);
          }}
          onOpenChat={(rideId, partnerId, partnerName) => {
            setDepartureReminderRide(null);
            setChatConfig({ rideId, partnerId, partnerName });
          }}
        />
      )}
      {/* Dev-only Firestore read/write budget counter (stripped in production builds) */}
      {import.meta.env.DEV && (
        <div className="fixed bottom-20 left-2 z-40 max-w-[260px]">
          {showDevQuota ? (
            <div className="bg-stone-900/95 text-stone-100 text-[10px] rounded-xl p-2.5 shadow-lg border border-stone-700 space-y-1">
              <div className="flex items-center justify-between gap-2 font-bold">
                <span>Dev Quota ({devQuota.totalReads}R / {devQuota.totalWrites}W)</span>
                <button
                  type="button"
                  onClick={() => setShowDevQuota(false)}
                  className="text-stone-400 hover:text-white cursor-pointer"
                >
                  Hide
                </button>
              </div>
              <div className="text-stone-300">
                Est. 200 DAU: ~{devQuota.totalReads * 200}R / ~{devQuota.totalWrites * 200}W
              </div>
              <div className="max-h-24 overflow-y-auto space-y-0.5 pt-1 border-t border-stone-700">
                {(Object.entries(devQuota.byScreen) as [string, { reads: number; writes: number }][]).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2 font-mono">
                    <span className="truncate">{k}</span>
                    <span>{v.reads}R/{v.writes}W</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowDevQuota(true)}
              className="bg-stone-900/80 text-stone-200 text-[10px] font-mono px-2 py-1 rounded-lg border border-stone-700 cursor-pointer"
            >
              Quota
            </button>
          )}
        </div>
      )}
      </div>
    </div>
  );
}

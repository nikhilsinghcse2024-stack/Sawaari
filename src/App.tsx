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
import { Download } from 'lucide-react';

export default function App() {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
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

  // PWA install prompt
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);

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
      themeMeta.setAttribute('content', isDark ? '#0b1120' : '#135b57');
    }
  }, [isDark]);

  const handleToggleTheme = () => setIsDark((prev) => !prev);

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

    // PWA beforeinstallprompt handler
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowInstallBanner(true);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    return () => {
      cancelled = true;
      unsubscribeAuth();
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  // 2. Real-Time Rides Synchronization
  useEffect(() => {
    const unsubscribeRides = api.listenToRides((allRides) => {
      setRides(allRides);
    });
    return () => unsubscribeRides();
  }, []);

  // 3. Real-Time Profile Updates
  useEffect(() => {
    if (!currentUser?.id) return;
    const unsubscribeProfile = api.listenToUserProfile(currentUser.id, (freshUser) => {
      if (freshUser) {
        setCurrentUser(freshUser);
      }
    });
    return () => unsubscribeProfile();
  }, [currentUser?.id]);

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
    const interval = setInterval(checkDriverPending, 8000);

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
    setCurrentUser(null);
    setActiveTab('home');
  };

  const handleRidePublished = async (newRide: Ride) => {
    setRides((prev) => [newRide, ...prev.filter((r) => r.id !== newRide.id)]);
  };

  const handleInstallPwa = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setShowInstallBanner(false);
    }
    setDeferredPrompt(null);
  };

  if (!authChecked) {
    return (
      <div className="min-h-dvh bg-stone-100 dark:bg-slate-950">
        <div className="mobile-shell bg-fun-theme items-center justify-center p-4">
          <div className="text-center space-y-3 bg-white/95 backdrop-blur-md p-6 rounded-3xl shadow-xl border border-stone-200/80 max-w-xs w-full">
            <div className="dark-logo-plate max-w-[230px] mx-auto rounded-2xl p-2 bg-white">
              <SawaariLogo variant="full" className="w-full h-auto drop-shadow-sm" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#135b57] uppercase tracking-widest mt-1">
                Sharda University Agra
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 text-xs text-stone-500 pt-1">
              <div className="w-3.5 h-3.5 border-2 border-teal-600 border-t-transparent rounded-full animate-spin" />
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

  return (
    <div className="min-h-dvh bg-stone-100 dark:bg-slate-950">
      <div className="mobile-shell bg-fun-theme text-stone-800 antialiased selection:bg-indigo-200 selection:text-indigo-950">
        {/* Top Header */}
        <Header
          currentUser={currentUser}
          onOpenNotifications={() => setSafetyModal({ isOpen: true, tab: 'notifications' })}
          unreadNotifsCount={unreadNotifsCount}
          onOpenProfile={() => setActiveTab('profile')}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
        />

        {/* Main Container */}
        <main className="flex-1 w-full px-3.5 pt-3 pb-24">
        {/* PWA Install Banner */}
        {showInstallBanner && (
          <div className="mb-3.5 p-3 bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-2xl shadow-md flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Download className="w-4 h-4 text-indigo-200 shrink-0" />
              <div className="text-xs leading-tight">
                <span className="font-bold">Install Sawaari App</span>
                <span className="block text-[10px] text-indigo-100">
                  Add to home screen for instant campus alerts
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleInstallPwa}
              className="px-3 py-1 bg-white text-indigo-600 font-bold text-xs rounded-xl shadow-xs hover:bg-indigo-50 shrink-0"
            >
              Install
            </button>
          </div>
        )}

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
          />
        )}
      </main>

      {/* Bottom Navigation */}
      <Navigation
        activeTab={activeTab}
        onChangeTab={(t) => setActiveTab(t)}
        pendingRequestsCount={pendingRequestsCount}
      />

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
            const all = await api.getRides();
            setRides(all);
            const me = await api.getUser(currentUser.id).catch(() => null);
            if (me) setCurrentUser(me);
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
            const me = await api.getUser(currentUser.id).catch(() => null);
            if (me) setCurrentUser(me);
            const allRides = await api.getRides();
            setRides(allRides);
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
      </div>
    </div>
  );
}

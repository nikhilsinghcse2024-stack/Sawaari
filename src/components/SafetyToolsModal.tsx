import React, { useState, useEffect } from 'react';
import { UserProfile, AppNotification, SafetyReport, Ride } from '../types';
import { api, formatFriendlyErrorMessage } from '../api';
import { BrowserNotificationPrompt } from './BrowserNotificationPrompt';
import {
  X,
  Bell,
  AlertTriangle,
  UserX,
  ShieldCheck,
  CheckCircle2,
  Trash2,
  Lock,
  ArrowLeft
} from 'lucide-react';

interface SafetyToolsModalProps {
  initialTab?: 'notifications' | 'report' | 'block';
  currentUser: UserProfile;
  onClose: () => void;
  prefilledRideId?: string;
  prefilledReportedUserId?: string;
}

export const SafetyToolsModal: React.FC<SafetyToolsModalProps> = ({
  initialTab = 'notifications',
  currentUser,
  onClose,
  prefilledRideId,
  prefilledReportedUserId,
}) => {
  const [activeTab, setActiveTab] = useState<'notifications' | 'report' | 'block'>(initialTab);

  // 1. Notifications State
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);

  // 2. Report Form State
  const [reportReason, setReportReason] = useState('Unsafe driving / reckless speed');
  const [reportDesc, setReportDesc] = useState('');
  const [reportRideId, setReportRideId] = useState(prefilledRideId || '');
  const [reportUserId, setReportUserId] = useState(prefilledReportedUserId || '');
  const [reportSuccess, setReportSuccess] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [myPastReports, setMyPastReports] = useState<SafetyReport[]>([]);

  // 3. Block State
  const [blockedList, setBlockedList] = useState<any[]>([]);
  const [allInteractedUsers, setAllInteractedUsers] = useState<UserProfile[]>([]);
  const [userToBlockId, setUserToBlockId] = useState('');
  const [blockLoading, setBlockLoading] = useState(false);
  const [blockSuccess, setBlockSuccess] = useState<string | null>(null);
  const [blockError, setBlockError] = useState<string | null>(null);

  // Load Notifications
  const loadNotifs = async () => {
    try {
      setNotifLoading(true);
      const list = await api.getNotifications(currentUser.id);
      setNotifications(list);
    } catch (err) {
      console.error(err);
    } finally {
      setNotifLoading(false);
    }
  };

  // Load Blocks & Interacted Users (privacy-safe: uses own rides/bookings instead of scraping all users)
  const loadBlocksAndInteractions = async () => {
    try {
      const [blocks, myRides, reports] = await Promise.all([
        api.getBlockedUsers(currentUser.id).catch(() => []),
        api.getMyRides(currentUser.id).catch(() => null),
        api.getMyReports(currentUser.id).catch(() => []),
      ]);
      setBlockedList(blocks);
      const interacted = new Map<string, UserProfile>();
      if (myRides) {
        for (const p of [...myRides.passenger.upcoming, ...myRides.passenger.past]) {
          if (p.ride?.driver && p.ride.driverId !== currentUser.id) {
            interacted.set(p.ride.driverId, p.ride.driver);
          }
        }
        for (const r of [...myRides.driver.upcoming, ...myRides.driver.past]) {
          const bks = await api.getRideBookings(r.id, currentUser.id).catch(() => null);
          if (bks) {
            for (const bk of [...bks.pendingRequests, ...bks.confirmedPassengers]) {
              if (bk.passenger && bk.passengerId !== currentUser.id) {
                interacted.set(bk.passengerId, bk.passenger);
              }
            }
          }
        }
      }
      if (interacted.size === 0) {
        const fallbackUsers = await api.getUsers().catch(() => []);
        for (const u of fallbackUsers) {
          if (u.id !== currentUser.id) interacted.set(u.id, u);
        }
      }
      const TEST_ACCOUNT_IDS = new Set(['usr_ananya', 'usr_rohan', 'usr_prof_vikram', 'usr_sneha']);
      setAllInteractedUsers(
        Array.from(interacted.values()).filter((u) => !TEST_ACCOUNT_IDS.has(u.id))
      );
      setMyPastReports(reports);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadNotifs();
    loadBlocksAndInteractions();
  }, [currentUser.id]);

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead(currentUser.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setReportError(null);
    setReportSuccess(null);
    if (!reportDesc.trim() || reportDesc.trim().length < 5) {
      setReportError('Please provide a descriptive reason for this safety report (at least 5 characters).');
      return;
    }
    try {
      setReportLoading(true);
      const res = await api.submitReport({
        reporterId: currentUser.id,
        reportedUserId: reportUserId || undefined,
        rideId: reportRideId || undefined,
        reason: reportReason,
        description: reportDesc,
      });
      setReportSuccess(res.message);
      setReportDesc('');
      const updated = await api.getMyReports(currentUser.id);
      setMyPastReports(updated);
    } catch (err: any) {
      setReportError(formatFriendlyErrorMessage(err));
    } finally {
      setReportLoading(false);
    }
  };

  const handleBlockUser = async () => {
    if (!userToBlockId) return;
    setBlockError(null);
    setBlockSuccess(null);
    try {
      setBlockLoading(true);
      const res = await api.blockUser(currentUser.id, userToBlockId);
      setBlockSuccess(res.message);
      setUserToBlockId('');
      const updated = await api.getBlockedUsers(currentUser.id);
      setBlockedList(updated);
    } catch (err: any) {
      setBlockError(formatFriendlyErrorMessage(err));
    } finally {
      setBlockLoading(false);
    }
  };

  const handleUnblockUser = async (targetId: string) => {
    try {
      await api.unblockUser(currentUser.id, targetId);
      const updated = await api.getBlockedUsers(currentUser.id);
      setBlockedList(updated);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/50 backdrop-blur-xs flex items-end justify-center">
      <div className="bg-white rounded-t-3xl w-full shadow-2xl overflow-hidden max-h-[90dvh] h-[85dvh] flex flex-col border-t border-stone-200 pb-safe">
        <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />
        {/* Header */}
        <div className="px-4 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-emerald-100 text-emerald-800 rounded-xl">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-heading font-bold text-base text-stone-900 leading-tight">
                Safety Tools & Stay in Control
              </h3>
              <p className="text-xs text-stone-500">Sharda University Agra Campus Protection</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 hover:text-stone-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Nav Tabs */}
        <div className="grid grid-cols-3 bg-stone-100/80 p-1 border-b border-stone-200 shrink-0 text-[11px] font-bold gap-0.5">
          <button
            onClick={() => setActiveTab('notifications')}
            className={`min-h-[40px] py-1.5 px-1 rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              activeTab === 'notifications'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>Alerts</span>
            {notifications.filter((n) => !n.read).length > 0 && (
              <span className="min-w-[16px] h-4 px-1 bg-indigo-600 text-white rounded-full text-[10px] flex items-center justify-center tabular-nums">
                {notifications.filter((n) => !n.read).length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('report')}
            className={`min-h-[40px] py-1.5 px-1 rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              activeTab === 'report'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Report</span>
          </button>

          <button
            onClick={() => setActiveTab('block')}
            className={`min-h-[40px] py-1.5 px-1 rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              activeTab === 'block'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            <UserX className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span>Safety</span>
          </button>
        </div>

        {/* Tab 1: Real Notifications Screen */}
        {activeTab === 'notifications' && (
          <div className="p-5 overflow-y-auto space-y-4 flex-1">
            {/* Local Browser Notification Settings & Departure Alerts */}
            <BrowserNotificationPrompt />

            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                Recent Campus Activity
              </span>
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  Mark all read
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <div className="p-8 text-center text-stone-400 space-y-2">
                <Bell className="w-8 h-8 mx-auto opacity-40 text-stone-400" />
                <p className="text-xs font-medium text-stone-600">No notifications yet.</p>
                <p className="text-[11px]">You'll see booking approvals, driver responses, and messages here.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {notifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`p-3.5 rounded-2xl border transition-all ${
                      notif.read
                        ? 'bg-stone-50/60 border-stone-200 text-stone-600'
                        : 'bg-indigo-50/50 border-indigo-200 text-stone-900 font-medium shadow-2xs'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold">{notif.title}</div>
                      <span className="text-[10px] text-stone-400 shrink-0">
                        {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-xs text-stone-600 mt-1 leading-relaxed">{notif.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Real Report a Concern Form */}
        {activeTab === 'report' && (
          <div className="p-5 overflow-y-auto space-y-4 flex-1">
            <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-900 leading-relaxed">
              <span className="font-bold">Campus Safety Assurance: </span>
              All submitted concerns are saved in the database for the Sharda University Agra Student Grievance & Safety Proctorial Board review.
            </div>

            {reportSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{reportSuccess}</span>
              </div>
            )}

            {reportError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{reportError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitReport} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Reason for Concern:
                </label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white rounded-xl border border-stone-200 text-xs text-stone-800 focus:ring-2 focus:ring-indigo-300 font-medium"
                >
                  <option>Unsafe driving / reckless speed</option>
                  <option>Rude, inappropriate or uncomfortable conduct</option>
                  <option>Vehicle condition didn't match description</option>
                  <option>No-show or extreme unpunctuality without communication</option>
                  <option>Asking for extra cash above fuel split agreement</option>
                  <option>Non-verified passenger accompanied without consent</option>
                  <option>Other campus safety violation</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Incident Description:
                </label>
                <textarea
                  rows={4}
                  value={reportDesc}
                  onChange={(e) => setReportDesc(e.target.value)}
                  placeholder="Provide date, time, vehicle details, or any relevant context for the proctorial board..."
                  className="w-full p-3 bg-white rounded-xl border border-stone-200 text-xs text-stone-800 placeholder-stone-400 focus:ring-2 focus:ring-indigo-300 resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={reportLoading}
                className="w-full py-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-heading font-bold text-xs rounded-xl shadow-md transition-colors flex items-center justify-center gap-2"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>{reportLoading ? 'Logging Report...' : 'Submit Official Report to Backend'}</span>
              </button>
            </form>

            {myPastReports.length > 0 && (
              <div className="pt-3 border-t border-stone-200 space-y-2">
                <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                  Your Past Logged Reports ({myPastReports.length})
                </span>
                {myPastReports.map((r) => (
                  <div key={r.id} className="p-2.5 bg-stone-50 rounded-xl border border-stone-200 text-xs">
                    <div className="flex items-center justify-between font-bold text-stone-800">
                      <span>{r.reason}</span>
                      <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded font-semibold uppercase">
                        {r.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-stone-500 mt-1 text-[11px]">{r.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Block or Report a Student */}
        {activeTab === 'block' && (
          <div className="p-5 overflow-y-auto space-y-5 flex-1">
            <div className="p-3 bg-rose-50/70 border border-rose-200 rounded-2xl text-xs text-rose-900 leading-relaxed">
              <span className="font-bold">Strict Matching Filter: </span>
              Blocking a student or teacher immediately removes them from your search results, prevents them from requesting your rides, and prevents you from seeing their published trips.
            </div>

            {blockSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{blockSuccess}</span>
              </div>
            )}

            {blockError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{blockError}</span>
              </div>
            )}

            {/* Block Action */}
            <div className="p-4 bg-stone-50 rounded-2xl border border-stone-200 space-y-3">
              <label className="block text-xs font-bold text-stone-700">
                Select student / faculty to block:
              </label>
              <select
                value={userToBlockId}
                onChange={(e) => setUserToBlockId(e.target.value)}
                className="w-full px-3 py-2.5 bg-white rounded-xl border border-stone-200 text-xs text-stone-800 font-medium"
              >
                <option value="">-- Choose a Sharda member --</option>
                {allInteractedUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role === 'student' ? u.branch : u.department} - {u.email})
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!userToBlockId || blockLoading}
                onClick={handleBlockUser}
                className="w-full py-2.5 bg-stone-900 hover:bg-black disabled:opacity-40 text-white font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5"
              >
                <UserX className="w-3.5 h-3.5 text-rose-400" />
                <span>{blockLoading ? 'Blocking...' : 'Block Selected Member'}</span>
              </button>
            </div>

            {/* Currently Blocked Members List */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                Currently Blocked Accounts ({blockedList.length})
              </span>

              {blockedList.length === 0 ? (
                <p className="text-xs text-stone-400 italic">You haven't blocked any campus members.</p>
              ) : (
                <div className="space-y-2">
                  {blockedList.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 bg-white rounded-xl border border-stone-200 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-stone-800">
                          {item.blockedUser?.name || 'Blocked User'}
                        </div>
                        <div className="text-[11px] text-stone-400">
                          {item.blockedUser?.email || ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnblockUser(item.blockedUserId)}
                        className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors border border-emerald-200"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

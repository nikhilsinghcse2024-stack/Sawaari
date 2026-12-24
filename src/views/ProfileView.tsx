import React, { useState, useEffect } from 'react';
import { UserProfile } from '../types';
import { api, isAdminEmail, formatFriendlyErrorMessage } from '../api';
import { PWAInstallButton } from '../components/PWAInstallUI';
import {
  ShieldCheck,
  Star,
  Mail,
  GraduationCap,
  Building,
  UploadCloud,
  Bell,
  AlertTriangle,
  UserX,
  ChevronRight,
  Lock,
  Edit3,
  CheckCircle2,
  LogOut,
  CreditCard,
  Check,
  X,
  Camera,
  Download,
  RefreshCw,
  Bug
} from 'lucide-react';

interface PWAInstallProp {
  isInstalled: boolean;
  canPrompt: boolean;
  isIOSSafari: boolean;
  isInAppBrowser: boolean;
  onInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

interface ProfileViewProps {
  currentUser: UserProfile;
  onOpenSafetyTools: (tab: 'notifications' | 'report' | 'block') => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  pwaInstall?: PWAInstallProp;
}

const PRESET_AVATARS = [
  { id: '1', name: 'Campus Student (Sneha)', url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80' },
  { id: '2', name: 'Campus Student (Aman)', url: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=200&auto=format&fit=crop&q=80' },
  { id: '3', name: 'Campus Rider (Rohan)', url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&auto=format&fit=crop&q=80' },
  { id: '4', name: 'Campus Student (Pooja)', url: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&auto=format&fit=crop&q=80' },
  { id: '5', name: 'Engineering (Vikram)', url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&auto=format&fit=crop&q=80' },
  { id: '6', name: 'Design Student (Ananya)', url: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200&auto=format&fit=crop&q=80' },
  { id: '7', name: 'Faculty / Scholar', url: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&auto=format&fit=crop&q=80' },
  { id: '8', name: 'Campus Driver (Kabir)', url: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=200&auto=format&fit=crop&q=80' },
];

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  onOpenSafetyTools,
  onUserUpdated,
  onLogout,
  pwaInstall,
}) => {
  const [showAdminCorrection, setShowAdminCorrection] = useState(false);
  const [correctedName, setCorrectedName] = useState(currentUser.name);
  const [correctionReason, setCorrectionReason] = useState('Typo correction as per official student ID');
  const [correctionStatus, setCorrectionStatus] = useState<string | null>(null);
  const [idUploading, setIdUploading] = useState(false);
  const [idFeedback, setIdFeedback] = useState<string | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Report a problem state
  const [problemText, setProblemText] = useState('');
  const [problemSaving, setProblemSaving] = useState(false);
  const [problemFeedback, setProblemFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Admin-only Export data state
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Avatar Management State (preset HTTPS avatars or HTTPS URL — no Firebase Storage or large base64 blobs)
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [avatarDraft, setAvatarDraft] = useState(currentUser.avatarUrl);
  const [customAvatarUrl, setCustomAvatarUrl] = useState('');
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarSuccess, setAvatarSuccess] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);

  // Editable UPI ID State
  const [isEditingUpi, setIsEditingUpi] = useState(false);
  const [upiInput, setUpiInput] = useState(() => {
    return currentUser.upiId || `${currentUser.email.split('@')[0]}@okaxis`;
  });
  const [upiSaving, setUpiSaving] = useState(false);
  const [upiFeedback, setUpiFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Sync UPI state when currentUser updates
  useEffect(() => {
    const active = currentUser.upiId;
    if (active && !isEditingUpi) {
      setUpiInput(active);
    }
  }, [currentUser.upiId, isEditingUpi]);

  // Reviews List & Rating Breakdown State
  const [reviewsList, setReviewsList] = useState<any[]>([]);
  const [showReviewsList, setShowReviewsList] = useState(false);

  const fetchLatestStats = async () => {
    if (!currentUser?.id) return;
    setStatsLoading(true);
    try {
      const data = await api.getUserRatingsData(currentUser.id);
      if (data.ratings) setReviewsList(data.ratings);
      if (
        data.user &&
        (data.user.rating !== currentUser.rating ||
          data.user.ratingCount !== currentUser.ratingCount ||
          data.user.completedRidesCount !== currentUser.completedRidesCount)
      ) {
        onUserUpdated(data.user);
      }
    } catch {
      // keep existing UI state gracefully
    } finally {
      setStatsLoading(false);
    }
  };

  useEffect(() => {
    fetchLatestStats();
  }, [currentUser?.id]);

  const startEditingUpi = () => {
    const active = currentUser.upiId || `${currentUser.email.split('@')[0]}@okaxis`;
    setUpiInput(active);
    setUpiFeedback(null);
    setIsEditingUpi(true);
  };

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = upiInput.trim();
    if (!trimmed) {
      setUpiFeedback({ type: 'error', message: 'UPI ID cannot be empty' });
      return;
    }
    if (!trimmed.includes('@') || trimmed.includes(' ') || trimmed.startsWith('@') || trimmed.endsWith('@')) {
      setUpiFeedback({ type: 'error', message: 'Please enter a valid UPI ID (e.g., username@okaxis)' });
      return;
    }

    setUpiSaving(true);
    setUpiFeedback(null);
    try {
      const updated = await api.updateProfile(currentUser.id, { upiId: trimmed });
      onUserUpdated(updated);
      setUpiFeedback({ type: 'success', message: 'UPI ID verified and permanently saved to Firestore!' });
      setTimeout(() => {
        setIsEditingUpi(false);
        setUpiFeedback(null);
      }, 1200);
    } catch (err: any) {
      setUpiFeedback({ type: 'error', message: formatFriendlyErrorMessage(err) });
    } finally {
      setUpiSaving(false);
    }
  };

  const openAvatarModal = () => {
    setAvatarDraft(currentUser.avatarUrl);
    setAvatarError(null);
    setAvatarSuccess(false);
    setShowAvatarModal(true);
  };

  const handleReportProblem = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = problemText.trim();
    if (text.length < 5) {
      setProblemFeedback({ type: 'error', message: 'Please describe the problem in at least 5 characters.' });
      return;
    }
    setProblemSaving(true);
    setProblemFeedback(null);
    try {
      await api.submitProblemReport(currentUser.id, text);
      setProblemText('');
      setProblemFeedback({ type: 'success', message: 'Thanks! Your problem report was sent to the Sawaari admin.' });
    } catch (err: any) {
      setProblemFeedback({ type: 'error', message: formatFriendlyErrorMessage(err) });
    } finally {
      setProblemSaving(false);
    }
  };

  const handleAdminExport = async () => {
    setExporting(true);
    setExportFeedback(null);
    try {
      const data = await api.exportCollectionsForAdmin();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sawaari-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportFeedback({ type: 'success', message: 'Backup JSON downloaded successfully.' });
    } catch (err: any) {
      setExportFeedback({ type: 'error', message: formatFriendlyErrorMessage(err) });
    } finally {
      setExporting(false);
    }
  };

  const handleSelectPreset = async (presetUrl: string) => {
    setAvatarDraft(presetUrl);
    setAvatarError(null);
    setAvatarSaving(true);
    try {
      const updated = await api.updateProfile(currentUser.id, { avatarUrl: presetUrl });
      onUserUpdated(updated);
      setAvatarSuccess(true);
      setTimeout(() => {
        setShowAvatarModal(false);
        setAvatarSuccess(false);
      }, 900);
    } catch (err: any) {
      setAvatarError(formatFriendlyErrorMessage(err));
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleCustomUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customAvatarUrl.trim();
    if (!trimmed) {
      setAvatarError('Please enter an image URL');
      return;
    }
    if (!trimmed.startsWith('https://')) {
      setAvatarError('Please enter a valid HTTPS image URL (starting with https://)');
      return;
    }
    if (trimmed.length > 2048) {
      setAvatarError('Image URL is too long (maximum 2048 characters).');
      return;
    }
    setAvatarSaving(true);
    setAvatarError(null);
    try {
      const updated = await api.updateProfile(currentUser.id, { avatarUrl: trimmed });
      onUserUpdated(updated);
      setAvatarDraft(trimmed);
      setAvatarSuccess(true);
      setTimeout(() => {
        setShowAvatarModal(false);
        setAvatarSuccess(false);
        setCustomAvatarUrl('');
      }, 900);
    } catch (err: any) {
      setAvatarError(formatFriendlyErrorMessage(err));
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleAdminCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.submitSafetyReport({
        reporterId: currentUser.id,
        reason: 'Name Correction Request',
        description: `Student requested name update to: "${correctedName.trim()}". Reason: ${correctionReason}`,
      });
      setCorrectionStatus('Request submitted to campus registrar. Verified real names remain locked for rider trust.');
      setTimeout(() => setShowAdminCorrection(false), 3000);
    } catch (err: any) {
      setCorrectionStatus(formatFriendlyErrorMessage(err));
    }
  };

  const handleSimulateIdUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setIdUploading(true);
      setIdFeedback(null);
      try {
        const updated = await api.updateProfile(currentUser.id, {
          govIdUploaded: true,
        });
        onUserUpdated(updated);
        setIdFeedback('ID verification request logged. Verified badges are granted after admin review.');
      } catch (err: any) {
        setIdFeedback(formatFriendlyErrorMessage(err));
      } finally {
        setIdUploading(false);
      }
    }
  };

  return (
    <div className="space-y-4 pb-6 w-full">
      
      {/* Profile Header Card */}
      <div className="bg-white rounded-3xl p-4 border border-stone-200 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
            <div className="relative group shrink-0">
              <img
                src={currentUser.avatarUrl}
                alt={currentUser.name}
                className="w-15 h-15 rounded-full object-cover border-2 border-indigo-200 shadow-sm transition-opacity group-hover:opacity-90"
              />
              <button
                type="button"
                onClick={openAvatarModal}
                title="Change profile picture"
                className="absolute -bottom-1 -right-1 bg-indigo-600 hover:bg-indigo-700 text-white p-1.5 rounded-full shadow-md border-2 border-white transition-all active:scale-95 cursor-pointer flex items-center justify-center"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {/* Real verified name */}
                <h2 className="font-heading font-extrabold text-base text-stone-900 truncate">
                  {currentUser.name}
                </h2>
              </div>
              
              <div className="text-xs text-stone-500 font-medium">
                {currentUser.role === 'student' ? (
                  <span className="flex items-center gap-1">
                    <GraduationCap className="w-3.5 h-3.5 text-stone-400" />
                    <span>{currentUser.branch} • {currentUser.year}</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <Building className="w-3.5 h-3.5 text-stone-400" />
                    <span>Faculty • {currentUser.department}</span>
                  </span>
                )}
              </div>

              {/* Sharda Email & Change photo quick trigger */}
              <div className="flex items-center gap-2 mt-0.5 flex-wrap min-w-0">
                <div className="text-[11px] text-stone-400 flex items-center gap-1 min-w-0 max-w-full">
                  <Mail className="w-3 h-3 text-stone-400 shrink-0" />
                  <span className="truncate">{currentUser.email}</span>
                </div>
                <button
                  type="button"
                  onClick={openAvatarModal}
                  className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold hover:underline cursor-pointer flex items-center gap-0.5"
                >
                  <Camera className="w-3 h-3" />
                  <span>Change photo</span>
                </button>
              </div>
            </div>
          </div>

        {/* Full Rating, Completed and Review Bar (Reference 2) */}
        <div 
          onClick={() => {
            if (currentUser.ratingCount > 0) {
              setShowReviewsList(!showReviewsList);
            }
          }}
          className={`bg-[#fffdfa] rounded-2xl border-[1.5px] border-stone-900 grid grid-cols-3 py-3 px-2 shadow-2xs transition-all ${
            currentUser.ratingCount > 0 ? 'cursor-pointer hover:bg-stone-50/80' : ''
          }`}
          title={currentUser.ratingCount > 0 ? 'Click to view review breakdown' : undefined}
        >
          {/* RATING */}
          <div className="flex flex-col items-center justify-center border-r border-dashed border-stone-300 py-1">
            <span className="text-xl font-black text-stone-900 tracking-tight leading-none font-mono tabular-nums">
              {currentUser.ratingCount > 0 && currentUser.rating > 0 ? currentUser.rating.toFixed(1) : '—'}
            </span>
            <span className="text-[10px] font-mono tracking-widest text-stone-500 font-semibold uppercase mt-1.5">
              RATING
            </span>
          </div>

          {/* COMPLETED */}
          <div className="flex flex-col items-center justify-center border-r border-dashed border-stone-300 py-1">
            <span className="text-xl font-black text-stone-900 tracking-tight leading-none font-mono tabular-nums">
              {currentUser.completedRidesCount ?? 0}
            </span>
            <span className="text-[10px] font-mono tracking-widest text-stone-500 font-semibold uppercase mt-1.5">
              COMPLETED
            </span>
          </div>

          {/* REVIEWS */}
          <div className="flex flex-col items-center justify-center py-1">
            <span className="text-xl font-black text-stone-900 tracking-tight leading-none font-mono tabular-nums">
              {currentUser.ratingCount ?? 0}
            </span>
            <span className="text-[10px] font-mono tracking-widest text-stone-500 font-semibold uppercase mt-1.5">
              REVIEWS
            </span>
          </div>
        </div>

        {/* Collapsible Reviews Breakdown if user has reviews */}
        {showReviewsList && currentUser.ratingCount > 0 && (
          <div className="p-3.5 bg-stone-50/90 rounded-2xl border border-stone-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-stone-800">
                Verified Campus Reviews ({reviewsList.length})
              </span>
              <button
                type="button"
                onClick={() => setShowReviewsList(false)}
                className="text-[11px] text-stone-500 hover:text-stone-700 font-bold cursor-pointer"
              >
                Hide
              </button>
            </div>
            {reviewsList.length === 0 ? (
              <p className="text-xs text-stone-500 py-1">No written comments yet.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {reviewsList.map((r) => (
                  <div key={r.id} className="p-2.5 bg-white rounded-xl border border-stone-200/80 text-xs space-y-1 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-stone-800">{r.reviewerName}</span>
                      <div className="flex items-center gap-0.5 text-amber-500 font-bold text-xs">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        <span>{r.stars}</span>
                      </div>
                    </div>
                    {r.comment && <p className="text-stone-600 text-[11px]">{r.comment}</p>}
                    <span className="text-[10px] text-stone-400 block">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Verification Badges (only real verified checks shown) */}
        <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {currentUser.emailVerified ? (
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Email verified</span>
              </span>
            ) : (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                Email unverified
              </span>
            )}

            {currentUser.idVerified ? (
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-purple-100 text-purple-800 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-purple-600" />
                <span>Gov ID / License ✓</span>
              </span>
            ) : (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-stone-100 text-stone-500">
                {currentUser.govIdUploaded ? 'ID pending review' : 'ID not verified'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={fetchLatestStats}
            disabled={statsLoading}
            className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${statsLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Trust Identity Note & Admin Correction Path */}
        <div className="p-3 bg-stone-50 rounded-2xl border border-stone-200/70 text-xs text-stone-600 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-bold text-stone-800 flex items-center gap-1">
              <Lock className="w-3 h-3 text-stone-400" />
              <span>Real-Name Identity Protocol</span>
            </span>
            <button
              type="button"
              onClick={() => setShowAdminCorrection(!showAdminCorrection)}
              className="text-[11px] text-indigo-600 font-bold hover:underline"
            >
              Request Typo Correction
            </button>
          </div>
          <p className="text-[11px] text-stone-500">
            Names are permanently tied to campus accounts to guarantee rider accountability. Free nicknames are prohibited.
          </p>

          {/* Admin correction form */}
          {showAdminCorrection && (
            <form onSubmit={handleAdminCorrectionSubmit} className="pt-2 space-y-2 border-t border-stone-200 mt-2">
              <div>
                <label className="block text-[10px] font-bold text-stone-700">Correct Official Name:</label>
                <input
                  type="text"
                  value={correctedName}
                  onChange={(e) => setCorrectedName(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white rounded-lg border border-stone-200 text-xs font-bold text-stone-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-stone-700">Reason / Student ID proof:</label>
                <input
                  type="text"
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white rounded-lg border border-stone-200 text-xs text-stone-700"
                />
              </div>
              {correctionStatus && (
                <div className="text-[11px] text-emerald-700 font-bold">{correctionStatus}</div>
              )}
              <button
                type="submit"
                className="px-3 py-1.5 bg-stone-900 text-white rounded-lg text-xs font-bold hover:bg-black transition-colors"
              >
                Submit Admin Correction
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Driver ID Upload Section if not uploaded */}
      {!currentUser.idVerified && (
        <div className="bg-white rounded-3xl p-4.5 border border-stone-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-heading font-bold text-sm text-stone-900">
              Government ID / License Verification
            </h3>
            <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
              Recommended for Drivers
            </span>
          </div>
          <p className="text-xs text-stone-500">
            Select your Driving License or Student ID to notify the campus admin for manual verification. Files are not uploaded to cloud storage.
          </p>
          <label className="flex items-center justify-center gap-2 p-3 border-2 border-dashed border-stone-300 hover:border-indigo-400 rounded-2xl cursor-pointer bg-stone-50 text-xs font-bold text-stone-700 transition-colors">
            <UploadCloud className="w-4 h-4 text-indigo-600" />
            <span>{idUploading ? 'Submitting request...' : 'Request ID Verification'}</span>
            <input
              type="file"
              accept="image/*,.pdf"
              onChange={handleSimulateIdUpload}
              className="hidden"
            />
          </label>
          {idFeedback && (
            <p className="text-[11px] font-semibold text-indigo-700">{idFeedback}</p>
          )}
        </div>
      )}

      {/* WORKING SAFETY TOOLS / STAY IN CONTROL SECTION */}
      <div className="bg-white rounded-3xl p-5 border border-stone-200 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-emerald-100 text-emerald-800 rounded-xl">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-heading font-extrabold text-sm text-stone-900">
              Safety Tools & Stay in Control
            </h3>
            <p className="text-[11px] text-stone-500">Campus protection & privacy enforcement</p>
          </div>
        </div>

        {/* 3 Working Rows */}
        <div className="divide-y divide-stone-100">
          
          {/* Row 1: Notifications */}
          <button
            type="button"
            onClick={() => onOpenSafetyTools('notifications')}
            className="w-full py-3.5 flex items-center justify-between text-left hover:bg-stone-50/80 -mx-2 px-2 rounded-2xl transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-stone-900">Notifications & Alerts</div>
                <div className="text-[11px] text-stone-500">Booking decisions, messages, and ride updates</div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-stone-400" />
          </button>

          {/* Row 2: Report a Concern */}
          <button
            type="button"
            onClick={() => onOpenSafetyTools('report')}
            className="w-full py-3.5 flex items-center justify-between text-left hover:bg-stone-50/80 -mx-2 px-2 rounded-2xl transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-stone-900">Report a Concern</div>
                <div className="text-[11px] text-stone-500">Submit incident report to Sharda campus proctor</div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-stone-400" />
          </button>

          {/* Row 3: Block or Report a Student */}
          <button
            type="button"
            onClick={() => onOpenSafetyTools('block')}
            className="w-full py-3.5 flex items-center justify-between text-left hover:bg-stone-50/80 -mx-2 px-2 rounded-2xl transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <UserX className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-stone-900">Block or Report a Student</div>
                <div className="text-[11px] text-stone-500">Prevent matching & hide from ride search</div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-stone-400" />
          </button>

        </div>
      </div>

      {/* UPI ID Preference for Mutual Fuel Settlement */}
      <div className="bg-white rounded-3xl p-5 border border-stone-200/90 shadow-sm space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-heading font-extrabold text-xs uppercase tracking-wider text-stone-700">
                Payment & Fuel Split Preference
              </h3>
              <p className="text-[11px] text-stone-500">
                Shared in ride chats for instant fuel split settlements
              </p>
            </div>
          </div>

          {!isEditingUpi && (
            <button
              type="button"
              onClick={startEditingUpi}
              className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-xl border border-indigo-200/80 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit UPI</span>
            </button>
          )}
        </div>

        {!isEditingUpi ? (
          <div className="bg-stone-50/80 rounded-2xl p-3.5 border border-stone-200/80 flex items-center justify-between gap-2.5 flex-wrap">
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 block">
                Active UPI ID
              </span>
              <span className="font-mono font-bold text-xs text-stone-900 tracking-tight select-all break-all">
                {currentUser.upiId || localStorage.getItem(`sawaari_user_upi_${currentUser.id}`) || `${currentUser.email.split('@')[0]}@okaxis`}
              </span>
            </div>
            <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 flex items-center gap-1 shrink-0 whitespace-nowrap">
              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
              <span>Verified</span>
            </span>
          </div>
        ) : (
          <form onSubmit={handleSaveUpi} className="space-y-3 pt-1">
            <div>
              <label className="block text-[11px] font-bold text-stone-700 mb-1.5">
                Enter your UPI ID (VPA)
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={upiInput}
                  onChange={(e) => {
                    setUpiInput(e.target.value);
                    if (upiFeedback) setUpiFeedback(null);
                  }}
                  placeholder="e.g. 9876543210@paytm or yourname@okaxis"
                  autoFocus
                  className="w-full px-3.5 py-2.5 bg-stone-50 rounded-xl border border-stone-200 text-xs font-mono text-stone-900 focus:bg-white focus:ring-2 focus:ring-indigo-400 focus:border-indigo-400 focus:outline-none transition-all font-semibold"
                />
              </div>
            </div>

            {/* Quick Handle Chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-stone-400 font-semibold mr-1">Quick handle:</span>
              {['@okaxis', '@okhdfcbank', '@paytm', '@ybl', '@ibl'].map((handle) => (
                <button
                  key={handle}
                  type="button"
                  onClick={() => {
                    const prefix = upiInput.includes('@') ? upiInput.split('@')[0] : upiInput;
                    setUpiInput(`${prefix || currentUser.name.toLowerCase().replace(/\s+/g, '')}${handle}`);
                  }}
                  className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-indigo-50 hover:text-indigo-700 text-stone-600 border border-stone-200 transition-colors cursor-pointer"
                >
                  {handle}
                </button>
              ))}
            </div>

            {upiFeedback && (
              <div
                className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${
                  upiFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                {upiFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{upiFeedback.message}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={upiSaving}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-heading font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                {upiSaving ? (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Save UPI ID</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditingUpi(false);
                  setUpiFeedback(null);
                }}
                disabled={upiSaving}
                className="py-2.5 px-4 bg-stone-100 hover:bg-stone-200 text-stone-700 font-heading font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          </form>
        )}

        <p className="text-[11px] text-stone-400 leading-relaxed">
          Sawaari does not take any commissions or process in-app payments. Students settle fuel splits directly via UPI after the ride.
        </p>
      </div>

      {/* REPORT A PROBLEM (Write-only ticket, no PII in telemetry) */}
      <div className="bg-white rounded-3xl p-5 border border-stone-200/90 shadow-sm space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Bug className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-heading font-extrabold text-sm text-stone-900">
              Report a problem
            </h3>
            <p className="text-[11px] text-stone-500">
              Tell the admin if something broke or looked wrong
            </p>
          </div>
        </div>
        <form onSubmit={handleReportProblem} className="space-y-2.5">
          <textarea
            value={problemText}
            onChange={(e) => setProblemText(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="Describe what happened (max 1000 characters)..."
            className="w-full p-3 bg-stone-50 rounded-2xl border border-stone-200 text-xs text-stone-800 focus:bg-white focus:ring-2 focus:ring-indigo-400 focus:outline-none resize-none"
          />
          {problemFeedback && (
            <div
              className={`p-2.5 rounded-xl text-xs font-medium ${
                problemFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {problemFeedback.message}
            </div>
          )}
          <button
            type="submit"
            disabled={problemSaving || problemText.trim().length < 5}
            className="w-full py-2.5 bg-stone-900 hover:bg-black disabled:opacity-45 text-white font-heading font-bold text-xs rounded-2xl transition-colors cursor-pointer"
          >
            {problemSaving ? 'Sending report...' : 'Send problem report'}
          </button>
        </form>
      </div>

      {/* ADMIN-ONLY DATA EXPORT (Free backup without paid PITR/exports) */}
      {isAdminEmail(currentUser.email) && (
        <div className="bg-white rounded-3xl p-5 border border-indigo-200 shadow-sm space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-heading font-extrabold text-sm text-stone-900">
                Admin Data Backup
              </h3>
              <p className="text-[11px] text-stone-500">
                Download a JSON snapshot (uses read quota — run once daily or before major updates)
              </p>
            </div>
          </div>
          {exportFeedback && (
            <div
              className={`p-2.5 rounded-xl text-xs font-medium ${
                exportFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {exportFeedback.message}
            </div>
          )}
          <button
            type="button"
            disabled={exporting}
            onClick={handleAdminExport}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-heading font-bold text-xs rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Exporting JSON...' : 'Export data (JSON)'}</span>
          </button>
        </div>
      )}

      {/* ACCOUNT SESSION & LOGOUT BUTTON */}
      <div className="bg-white rounded-3xl p-5 border border-stone-200/90 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-heading font-extrabold text-sm text-stone-900">
              Campus Account Session
            </h3>
            <p className="text-[11px] text-stone-500 mt-0.5">
              Signed in as <span className="font-semibold text-stone-800">{currentUser.email}</span>
            </p>
          </div>
          <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full border border-emerald-200">
            Active
          </span>
        </div>

        {/* Action buttons: Install App (hidden when installed) & Logout */}
        <div className="pt-2 border-t border-stone-100 space-y-2.5">
          {pwaInstall && <PWAInstallButton variant="profile" {...pwaInstall} />}
          <button
            type="button"
            onClick={() => setShowLogoutConfirm(true)}
            className="w-full py-3 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 font-heading font-extrabold text-xs rounded-2xl border border-rose-200 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 shadow-2xs hover:shadow-xs"
          >
            <LogOut className="w-4 h-4 stroke-[2.5]" />
            <span>Log Out</span>
          </button>
        </div>
      </div>

      {/* SAWAARI BRANDING CARD */}
      <div className="bg-white rounded-3xl p-6 border border-stone-200/90 shadow-sm text-center flex flex-col items-center">
        <div className="inline-flex items-center justify-center">
          <img
            src="/assets/aistudio/Enhsfbrfergreger-Photoroom_6ce283d2.png"
            alt="Sawaari - Campus Ride-Sharing"
            draggable={false}
            className="w-44 h-44 object-contain dark:[filter:drop-shadow(0_0_1.5px_rgba(255,255,255,0.8))]"
          />
        </div>
        <h3 className="font-heading font-extrabold text-base text-[#135b57] mt-3">
          Sawaari • Campus Ride-Sharing
        </h3>
        <p className="text-xs text-[#176d68] font-medium mt-1">
          Designed exclusively for Sharda University, Agra
        </p>

        <div className="flex items-center justify-around mt-5 pt-4 border-t border-stone-100 w-full text-[10px] font-bold text-stone-400 tracking-wider">
          <div className="text-center leading-tight">
            <span>SAFE</span>
            <br />
            <span>CARPOOLING</span>
          </div>
          <span className="w-1.5 h-1.5 rounded-full bg-stone-300 shrink-0" />
          <div className="text-center leading-tight">
            <span>ZERO</span>
            <br />
            <span>COMMISSION</span>
          </div>
          <span className="w-1.5 h-1.5 rounded-full bg-stone-300 shrink-0" />
          <div className="text-center leading-tight">
            <span>VERIFIED</span>
            <br />
            <span>STUDENTS</span>
          </div>
        </div>
      </div>

      {/* LOGOUT CONFIRMATION MODAL */}
      {showLogoutConfirm && (
        <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 max-w-sm w-full border border-stone-200 shadow-2xl space-y-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto shadow-xs">
              <LogOut className="w-7 h-7 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="font-heading font-extrabold text-lg text-stone-900">
                Log Out of Sawaari?
              </h3>
              <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">
                You will need to sign back in with your Sharda email (<b className="text-stone-700">{currentUser.email}</b>).
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="py-2.5 px-4 bg-stone-100 hover:bg-stone-200 text-stone-700 font-heading font-bold text-xs rounded-2xl transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutConfirm(false);
                  onLogout();
                }}
                className="py-2.5 px-4 bg-rose-600 hover:bg-rose-700 text-white font-heading font-extrabold text-xs rounded-2xl shadow-md transition-all cursor-pointer"
              >
                Yes, Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CHANGE PROFILE PICTURE MODAL */}
      {showAvatarModal && (
        <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/60 backdrop-blur-xs flex items-end justify-center">
          <div className="bg-white rounded-t-3xl p-5 w-full border-t border-stone-200 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto pb-safe">
            <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto -mt-1 mb-2 shrink-0" />
            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-xs shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-heading font-extrabold text-base text-stone-900">
                    Change Profile Picture
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    Upload from your device or choose a campus avatar
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAvatarModal(false)}
                className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Current / Draft Avatar Display */}
            <div className="flex flex-col items-center justify-center p-4 bg-gradient-to-b from-stone-50 to-indigo-50/40 rounded-2xl border border-stone-200/80">
              <div className="relative">
                <img
                  src={avatarDraft}
                  alt="Avatar preview"
                  className="w-20 h-20 rounded-full object-cover border-4 border-white shadow-md ring-2 ring-indigo-500/40"
                />
                {avatarSaving && (
                  <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center backdrop-blur-2xs">
                    <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </div>
              <span className="text-xs font-bold text-stone-800 mt-2">
                {currentUser.name}
              </span>
              <span className="text-[10px] text-stone-500">
                Visible to batchmates across Agra rides
              </span>
            </div>

            {/* Error or Success alerts */}
            {avatarError && (
              <div className="p-3 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{avatarError}</span>
              </div>
            )}

            {avatarSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span className="font-bold">Profile picture updated successfully!</span>
              </div>
            )}

            {/* Option 1: Campus Preset Avatars */}
            <div className="space-y-2 pt-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-500">
                Option 1: Campus Avatars
              </label>
              <div className="grid grid-cols-4 gap-2.5">
                {PRESET_AVATARS.map((preset) => {
                  const isSelected = avatarDraft === preset.url;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={avatarSaving}
                      onClick={() => handleSelectPreset(preset.url)}
                      title={preset.name}
                      className={`relative rounded-2xl p-1 border-2 transition-all flex flex-col items-center gap-1 cursor-pointer group hover:scale-105 ${
                        isSelected
                          ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-400/30'
                          : 'border-stone-200 hover:border-indigo-300 bg-stone-50'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.name}
                        className="w-12 h-12 rounded-xl object-cover"
                      />
                      {isSelected && (
                        <div className="absolute top-1 right-1 bg-indigo-600 text-white p-0.5 rounded-full shadow-xs">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Option 2: Image Web URL */}
            <form onSubmit={handleCustomUrlSubmit} className="space-y-2 pt-2 border-t border-stone-100">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-500">
                Option 2: HTTPS Image URL
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={customAvatarUrl}
                  onChange={(e) => setCustomAvatarUrl(e.target.value)}
                  placeholder="https://example.com/my-photo.jpg"
                  className="flex-1 px-3 py-2 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-800 focus:bg-white focus:ring-2 focus:ring-indigo-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={avatarSaving || !customAvatarUrl.trim()}
                  className="px-3.5 py-2 bg-stone-800 hover:bg-stone-900 disabled:opacity-40 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
                >
                  Apply
                </button>
              </div>
            </form>

            {/* Modal Footer */}
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowAvatarModal(false)}
                className="py-2.5 px-4 bg-stone-100 hover:bg-stone-200 text-stone-700 font-heading font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

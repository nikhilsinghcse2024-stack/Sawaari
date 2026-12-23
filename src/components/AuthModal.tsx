import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { UserProfile, UserRole, Gender } from '../types';
import { api, isCollegeEmail, COLLEGE_DOMAIN, formatFriendlyErrorMessage } from '../api';
import { auth } from '../firebase/config';
import { isEmbeddedWebView, isMedianApp, hasMedianSocialLogin } from '../utils/platform';
import { SawaariLogo } from './SawaariLogo';
import {
  ShieldCheck,
  Mail,
  Lock,
  Phone,
  User,
  GraduationCap,
  Building,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  X,
  CreditCard,
  Sparkles,
  Eye,
  EyeOff,
  KeyRound,
  Smartphone
} from 'lucide-react';

interface AuthModalProps {
  onSuccess: (user: UserProfile) => void;
  onClose?: () => void;
  availableUsers?: UserProfile[];
}

export const AuthModal: React.FC<AuthModalProps> = ({ onSuccess, onClose }) => {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [step, setStep] = useState<'credentials' | 'profile' | 'reset-password'>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Track whether profile completion is from Google Sign-In or Email Signup
  const [signupSource, setSignupSource] = useState<'google' | 'email'>('email');
  const [authenticatedUid, setAuthenticatedUid] = useState<string | null>(null);
  const [googleIdToken, setGoogleIdToken] = useState<string | null>(null);

  // OTP / Set Password state (used for forgot password & legacy accounts without password)
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpPreviewNotice, setOtpPreviewNotice] = useState<string | null>(null);
  const [otpDevCode, setOtpDevCode] = useState<string | null>(null);
  const [otpPreviewUrl, setOtpPreviewUrl] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Profile fields (for first-time registration)
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<Gender>('male');
  const [branch, setBranch] = useState('Computer Science & Engineering');
  const [year, setYear] = useState('1st Year');
  const [department, setDepartment] = useState('Engineering & Technology');
  const [upiId, setUpiId] = useState('');

  // Detect WebView / Median.co APK wrapper
  const isWebView = isEmbeddedWebView();
  const canUseNativeGoogle = isMedianApp() && hasMedianSocialLogin();
  const showGoogleButton = !isWebView || canUseNativeGoogle;

  // Check if Firebase Auth already has an active Google user without a Firestore profile
  useEffect(() => {
    const checkCurrentUser = async () => {
      const currentFbUser = auth.currentUser;
      if (!currentFbUser) return;

      const fbEmail = currentFbUser.email || '';
      if (!isCollegeEmail(fbEmail)) {
        await api.logout().catch(() => {});
        setError(
          `Access restricted: Only verified Sharda University accounts (*${COLLEGE_DOMAIN}, *@sharda.ac.in) are permitted.`
        );
        return;
      }

      try {
        const existingProfile = await api.getUser(currentFbUser.uid);
        if (existingProfile) {
          onSuccess(existingProfile);
          return;
        }
      } catch {
        // No profile yet, proceed to profile setup
      }

      try {
        const idToken = await currentFbUser.getIdToken();
        setGoogleIdToken(idToken);
      } catch {}

      setSignupSource('google');
      setAuthenticatedUid(currentFbUser.uid);
      setEmail(fbEmail);
      if (currentFbUser.displayName) {
        setName(currentFbUser.displayName);
      }
      if (fbEmail.includes('@')) {
        setUpiId(`${fbEmail.split('@')[0]}@okaxis`);
      }
      setStep('profile');
      setInfoMessage('Google sign-in verified! Complete your campus profile to enter Sawaari.');
    };

    checkCurrentUser();
  }, [onSuccess]);

  // 1. Google Sign In (native Median bridge inside APK if installed, popup on standard browsers)
  const handleGoogleSignIn = async () => {
    setError(null);
    setInfoMessage(null);
    try {
      setLoading(true);
      const res = await api.signInWithGoogle();
      if (!res) return;

      if (res.user) {
        onSuccess(res.user);
      } else {
        setSignupSource('google');
        setAuthenticatedUid(res.firebaseUser.uid);
        setGoogleIdToken(res.idToken || null);
        setEmail(res.firebaseUser.email || '');
        if (res.firebaseUser.displayName) {
          setName(res.firebaseUser.displayName);
        }
        if (res.firebaseUser.email?.includes('@')) {
          setUpiId(`${res.firebaseUser.email.split('@')[0]}@okaxis`);
        }
        setStep('profile');
        setInfoMessage('Google sign-in verified! Complete your campus profile to finish.');
      }
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // 2. Email / Password Submission (Primary reliable login for Median.co APKs)
  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Please enter your college email address');
      return;
    }

    if (!isCollegeEmail(cleanEmail)) {
      setError(
        `No access other than college domain mail. Sawaari is strictly reserved for Sharda University (${COLLEGE_DOMAIN}).`
      );
      return;
    }

    if (!password || password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }

    try {
      setLoading(true);

      if (authMode === 'login') {
        const res = await api.signInWithEmail(cleanEmail, password);

        if (res.needsPasswordSetup) {
          setEmail(res.email || cleanEmail);
          setNewPassword(password);
          setOtpSent(false);
          setOtpCode('');
          setOtpDevCode(null);
          setOtpPreviewNotice(null);
          setOtpPreviewUrl(null);
          setStep('reset-password');
          setInfoMessage(
            res.message ||
              'Your account does not have a password yet. Verify your email below to set one and sign in.'
          );
          return;
        }

        if (res.user) {
          onSuccess(res.user);
          return;
        }

        if (res.firebaseUser) {
          const migrated = await api.checkAndMigrateLocalData(res.firebaseUser.uid, cleanEmail);
          if (migrated) {
            onSuccess(migrated);
            return;
          }
          setSignupSource('google');
          setAuthenticatedUid(res.firebaseUser.uid);
          try {
            setGoogleIdToken(await res.firebaseUser.getIdToken());
          } catch {}
          setUpiId(`${cleanEmail.split('@')[0]}@okaxis`);
          setStep('profile');
          return;
        }

        setError('No account found with this email. Please switch to "Create Account".');
      } else {
        // Email signup: collect profile details next, then persist user + password hash in one request
        setSignupSource('email');
        setGoogleIdToken(null);
        setAuthenticatedUid(null);
        if (!upiId && cleanEmail.includes('@')) {
          setUpiId(`${cleanEmail.split('@')[0]}@okaxis`);
        }
        setStep('profile');
      }
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // 3. Complete Profile (First-time setup for both Email Signup & Google Sign-In)
  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim() || name.trim().length < 3) {
      setError('Please provide your official verified real name as shown on your Sharda ID card');
      return;
    }

    if (!phone.trim() || phone.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 10-digit mobile number for ride coordination');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      setError(`No access other than college domain mail (${COLLEGE_DOMAIN}).`);
      return;
    }

    const finalUpi = upiId.trim() || `${cleanEmail.split('@')[0]}@okaxis`;

    try {
      setLoading(true);

      if (signupSource === 'email') {
        if (!password || password.length < 6) {
          setError('Password must be at least 6 characters.');
          setStep('credentials');
          return;
        }
        const saved = await api.registerAccount({
          email: cleanEmail,
          password,
          name: name.trim(),
          role,
          phone: phone.trim(),
          gender,
          branch: role === 'student' ? branch || 'Computer Science & Engineering' : undefined,
          year: role === 'student' ? year || '1st Year' : undefined,
          department: role === 'teacher' ? department || 'Engineering & Technology' : undefined,
          govIdUploaded: false,
          upiId: finalUpi,
        });
        setPassword('');
        onSuccess(saved);
        return;
      }

      if (!authenticatedUid) {
        setError('Session expired. Please sign in again.');
        setStep('credentials');
        return;
      }

      const defaultAvatar =
        gender === 'female'
          ? 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80'
          : 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&auto=format&fit=crop&q=80';

      const newProfile: UserProfile = {
        id: authenticatedUid,
        email: cleanEmail,
        name: name.trim(),
        role,
        phone: phone.trim(),
        phoneVerified: false,
        emailVerified: Boolean(googleIdToken),
        idVerified: false,
        govIdUploaded: false,
        gender,
        branch: role === 'student' ? branch || 'Computer Science & Engineering' : '',
        year: role === 'student' ? year || '1st Year' : '',
        department: role === 'teacher' ? department || 'Engineering & Technology' : '',
        avatarUrl: defaultAvatar,
        rating: 5.0,
        ratingCount: 0,
        completedRidesCount: 0,
        upiId: finalUpi,
        createdAt: new Date().toISOString(),
      };

      const saved = await api.createUserProfile(newProfile, googleIdToken || undefined);
      onSuccess(saved);
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // 4. Send OTP for password setup / reset
  const handleSendResetOtp = async () => {
    setError(null);
    setInfoMessage(null);
    setOtpDevCode(null);
    setOtpPreviewNotice(null);
    setOtpPreviewUrl(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !isCollegeEmail(cleanEmail)) {
      setError(`Please enter a valid Sharda University email (${COLLEGE_DOMAIN}).`);
      return;
    }

    try {
      setLoading(true);
      const res = await api.sendOtp(cleanEmail);
      if (res.isFallback && !res.devFallbackCode && !res.previewUrl) {
        setOtpSent(false);
        setError(
          res.smtpNotice ||
            'Email delivery is not configured yet. Please contact the app administrator.'
        );
        return;
      }
      setOtpSent(true);
      setResendCooldown(res.cooldownSeconds || 60);
      setInfoMessage(res.message);
      if (res.smtpNotice) setOtpPreviewNotice(res.smtpNotice);
      if (res.devFallbackCode) setOtpDevCode(res.devFallbackCode);
      if (res.previewUrl && res.previewUrl.startsWith('https://')) {
        setOtpPreviewUrl(res.previewUrl);
      }
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // 5. Verify OTP & Set New Password
  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !isCollegeEmail(cleanEmail)) {
      setError(`Please enter a valid Sharda University email (${COLLEGE_DOMAIN}).`);
      return;
    }
    if (!otpCode.trim() || otpCode.trim().length < 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }

    try {
      setLoading(true);
      const user = await api.setPasswordWithOtp(cleanEmail, otpCode.trim(), newPassword);
      setNewPassword('');
      setPassword('');
      onSuccess(user);
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3.5 overflow-y-auto pt-safe pb-safe">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-3xl w-full shadow-2xl border border-stone-200 overflow-hidden my-auto max-h-[94dvh] flex flex-col"
      >
        {/* Header Banner */}
        <div className="relative bg-gradient-to-br from-[#0f4b48] via-[#135b57] to-[#0a3533] p-5 text-white text-center shrink-0">
          {onClose && (
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}

          <div className="flex justify-center mb-2.5">
            <div className="dark-logo-plate w-24 h-20 rounded-2xl bg-white/95 flex items-center justify-center border border-white/60 shadow-md p-1 overflow-hidden">
              <SawaariLogo variant="badge" className="w-full h-full" />
            </div>
          </div>

          <h2 className="font-heading font-extrabold text-2xl tracking-wide uppercase">Sawaari</h2>
          <p className="text-emerald-100 text-xs font-semibold mt-0.5 tracking-wider uppercase">
            Campus Ride-Sharing • Sharda University, Agra
          </p>

          <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 backdrop-blur-md rounded-full text-[11px] font-bold text-emerald-200 border border-white/10">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
            <span>Strictly Verified @agra.sharda.ac.in</span>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto">
          {/* Error Message Alert */}
          {error && (
            <div className="mb-4">
              {error.includes('Google Sign-In was cancelled') || error.includes('blocked') ? (
                <div className="p-4 bg-emerald-50/90 border border-emerald-200 rounded-2xl text-xs space-y-2.5">
                  <div className="flex items-start gap-2.5 text-emerald-950 font-bold">
                    <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>Sign-In Notice</div>
                  </div>
                  <p className="text-emerald-900 text-[11px] leading-relaxed">{error}</p>
                  {showGoogleButton && (
                    <button
                      type="button"
                      onClick={() => handleGoogleSignIn()}
                      disabled={loading}
                      className="w-full py-2 px-3 bg-white hover:bg-emerald-100/70 border border-emerald-400 text-emerald-900 rounded-xl font-heading font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Retry Google Sign-In</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-medium flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">{error}</div>
                </div>
              )}
            </div>
          )}

          {/* Info Alert */}
          {infoMessage && (
            <div className="mb-4 p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-medium flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">{infoMessage}</div>
            </div>
          )}

          <AnimatePresence mode="wait">
            {step === 'credentials' && (
              <motion.div
                key="step-credentials"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                className="space-y-4"
              >
                {/* Google Sign-In: shown in standard browsers or Median APKs with native Social Login plugin */}
                {showGoogleButton && (
                  <>
                    <div>
                      <button
                        type="button"
                        onClick={() => handleGoogleSignIn()}
                        disabled={loading}
                        className="w-full py-3 px-4 bg-white hover:bg-emerald-50/40 border-2 border-emerald-600/40 hover:border-emerald-600 rounded-2xl text-xs font-heading font-extrabold text-stone-800 flex items-center justify-center gap-3 transition-all shadow-xs cursor-pointer active:scale-98 group"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          />
                        </svg>
                        <div className="flex items-center gap-2">
                          <span className="font-heading font-bold text-stone-900 group-hover:text-emerald-900">
                            Continue with Google
                          </span>
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-full">
                            Instant
                          </span>
                        </div>
                      </button>
                      <p className="text-[10px] text-stone-400 text-center mt-1.5">
                        Recommended: 1-click access with verified campus Google account
                      </p>
                    </div>

                    <div className="flex items-center my-3">
                      <div className="flex-1 border-t border-stone-200" />
                      <span className="px-3 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                        Or use password
                      </span>
                      <div className="flex-1 border-t border-stone-200" />
                    </div>
                  </>
                )}

                {!showGoogleButton && (
                  <div className="flex items-center gap-2.5 p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl text-[11px] text-emerald-900">
                    <Smartphone className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      Sign in directly with your campus email and password for instant, reliable access in the app.
                    </span>
                  </div>
                )}

                {/* Tab Switcher: Sign In vs Create Account */}
                <div className="flex p-1 bg-stone-100 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setError(null);
                      setInfoMessage(null);
                    }}
                    className={`flex-1 py-2 text-xs font-heading font-extrabold rounded-xl transition-all ${
                      authMode === 'login'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setError(null);
                      setInfoMessage(null);
                    }}
                    className={`flex-1 py-2 text-xs font-heading font-extrabold rounded-xl transition-all ${
                      authMode === 'signup'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <form onSubmit={handleCredentialsSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      Campus Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        inputMode="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="yourcollegemail@agra.sharda.ac.in"
                        className="w-full pl-10 pr-4 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0f4b48]"
                      />
                    </div>
                    <div className="text-[10px] text-stone-400 mt-1 pl-1">
                      Must end in <b>@agra.sharda.ac.in</b>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-stone-700">Password</label>
                      {authMode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setInfoMessage(null);
                            setOtpSent(false);
                            setOtpCode('');
                            setOtpDevCode(null);
                            setOtpPreviewNotice(null);
                            setOtpPreviewUrl(null);
                            setStep('reset-password');
                          }}
                          className="text-[11px] font-bold text-[#0f4b48] hover:underline cursor-pointer"
                        >
                          Forgot / Set password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full pl-10 pr-10 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0f4b48]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-0.5 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 bg-[#0f4b48] hover:bg-[#135b57] disabled:opacity-50 text-white font-heading font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                  >
                    {loading ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{authMode === 'login' ? 'Sign In to Sawaari' : 'Continue to Profile'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </motion.div>
            )}

            {step === 'reset-password' && (
              <motion.div
                key="step-reset-password"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between pb-2 border-b border-stone-100">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#0f4b48]" />
                    <h3 className="font-heading font-bold text-sm text-stone-900">
                      Set / Reset Password
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setInfoMessage(null);
                      setStep('credentials');
                    }}
                    className="text-xs text-stone-500 hover:text-stone-800 flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>
                </div>

                <p className="text-[11px] text-stone-600 leading-relaxed">
                  Verify your Sharda University email with a 6-digit code to set a password for your account and sign right in.
                </p>

                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    Campus Email Address
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="yourcollegemail@agra.sharda.ac.in"
                        className="w-full pl-9 pr-3 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0f4b48]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSendResetOtp}
                      disabled={loading || resendCooldown > 0}
                      className="px-3.5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-heading font-bold text-xs rounded-xl shrink-0 cursor-pointer"
                    >
                      {resendCooldown > 0 ? `${resendCooldown}s` : otpSent ? 'Resend' : 'Send Code'}
                    </button>
                  </div>
                </div>

                {(otpPreviewNotice || otpDevCode || otpPreviewUrl) && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-1">
                    {otpPreviewNotice && <p>{otpPreviewNotice}</p>}
                    {otpDevCode && (
                      <p className="font-mono font-bold text-sm tracking-widest text-indigo-700">
                        Verification Code: {otpDevCode}
                      </p>
                    )}
                    {otpPreviewUrl && (
                      <a
                        href={otpPreviewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-800 font-bold underline"
                      >
                        Open test inbox preview
                      </a>
                    )}
                  </div>
                )}

                {otpSent && (
                  <form onSubmit={handleConfirmResetPassword} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-bold text-stone-700 mb-1">
                        6-Digit Verification Code
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit code"
                        className="w-full px-4 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm font-mono font-bold tracking-[0.35em] text-center text-stone-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0f4b48]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-stone-700 mb-1">
                        New Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Minimum 6 characters"
                          className="w-full pl-10 pr-10 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0f4b48]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((prev) => !prev)}
                          aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-0.5 cursor-pointer"
                        >
                          {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3 bg-[#0f4b48] hover:bg-[#135b57] disabled:opacity-50 text-white font-heading font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {loading ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Save Password & Sign In</span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </motion.div>
            )}

            {step === 'profile' && (
              <motion.div
                key="step-profile"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between pb-2 border-b border-stone-100">
                  <div>
                    <h3 className="font-heading font-bold text-sm text-stone-900">
                      Complete Campus Profile
                    </h3>
                    <p className="text-[11px] text-stone-500">
                      Set up your student or faculty profile once.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStep('credentials');
                    }}
                    className="text-xs text-stone-500 hover:text-stone-800 flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>
                </div>

                <form onSubmit={handleCompleteProfile} className="space-y-3 max-h-[58vh] overflow-y-auto pr-1">
                  {/* Verified Full Name */}
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      Official Full Name <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="As on Sharda University ID card"
                        className="w-full pl-10 pr-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0f4b48]"
                      />
                    </div>
                  </div>

                  {/* Campus Role */}
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">Campus Role</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRole('student')}
                        className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                          role === 'student'
                            ? 'bg-[#0f4b48] text-white border-[#0f4b48]'
                            : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        <GraduationCap className="w-4 h-4" />
                        <span>Student</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole('teacher')}
                        className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                          role === 'teacher'
                            ? 'bg-[#0f4b48] text-white border-[#0f4b48]'
                            : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        <Building className="w-4 h-4" />
                        <span>Faculty / Staff</span>
                      </button>
                    </div>
                  </div>

                  {/* Phone Number */}
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      Mobile Number <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        inputMode="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full pl-10 pr-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0f4b48]"
                      />
                    </div>
                    <div className="text-[10px] text-stone-400 mt-1 pl-1">
                      Only shared with accepted ride participants
                    </div>
                  </div>

                  {/* Gender */}
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">Gender</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['male', 'female', 'other'] as Gender[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGender(g)}
                          className={`p-2 rounded-xl border text-xs font-bold capitalize cursor-pointer transition-all ${
                            gender === g
                              ? 'bg-stone-900 text-white border-stone-900'
                              : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Student Details or Teacher Department */}
                  {role === 'student' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-stone-700 mb-1">
                          Branch / Program
                        </label>
                        <input
                          type="text"
                          value={branch}
                          onChange={(e) => setBranch(e.target.value)}
                          placeholder="e.g. CSE, BCA, B.Tech"
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-stone-700 mb-1">Year</label>
                        <select
                          value={year}
                          onChange={(e) => setYear(e.target.value)}
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs"
                        >
                          <option value="1st Year">1st Year</option>
                          <option value="2nd Year">2nd Year</option>
                          <option value="3rd Year">3rd Year</option>
                          <option value="4th Year">4th Year</option>
                          <option value="Postgraduate">Postgraduate</option>
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-bold text-stone-700 mb-1">
                        Department
                      </label>
                      <input
                        type="text"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="e.g. School of Engineering, Management"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs"
                      />
                    </div>
                  )}

                  {/* UPI ID for Fuel Split */}
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      UPI ID (for Fuel Share)
                    </label>
                    <div className="relative">
                      <CreditCard className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="yourname@okaxis"
                        className="w-full pl-10 pr-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 bg-[#0f4b48] hover:bg-[#135b57] disabled:opacity-50 text-white font-heading font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98 mt-2"
                  >
                    {loading ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Save Profile & Start Carpooling</span>
                      </>
                    )}
                  </button>
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
};

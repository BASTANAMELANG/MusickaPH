import { CheckCircle2, ChevronDown, ChevronUp, Loader2, Music2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type AuthActionResult,
  type AuthSession,
  continueAsGuest,
  signInWithEmailPassword,
  signInWithFacebook,
  signInWithGoogle,
} from '../services/auth';

type ActiveAuthAction = 'google' | 'facebook' | 'email' | null;

interface SocialAuthModalProps {
  open: boolean;
  dismissible?: boolean;
  initialError?: string | null;
  initialStatus?: string | null;
  onClose?: () => void;
  onAuthenticated: (session: AuthSession) => void;
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.27-.96 2.34-2.04 3.06l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.18-2.04H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.75 0 5.06-.91 6.75-2.48l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0012 22z"
      />
      <path
        fill="#4A90E2"
        d="M6.3 13.73A5.97 5.97 0 016 12c0-.6.1-1.18.3-1.73V7.63H2.89A10 10 0 002 12c0 1.61.39 3.13 1.07 4.37l3.23-2.64z"
      />
      <path
        fill="#FBBC05"
        d="M12 6.07c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.03 14.74 2 12 2a10 10 0 00-9.11 5.63l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2z"
      />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <circle cx="12" cy="12" r="10" fill="#1877F2" />
      <path
        fill="#FFFFFF"
        d="M13.38 19v-6.38h2.14l.32-2.49h-2.46V8.54c0-.72.2-1.21 1.24-1.21h1.32V5.1a17.6 17.6 0 00-1.92-.1c-1.9 0-3.2 1.16-3.2 3.29v1.84H8.67v2.49h2.15V19h2.56z"
      />
    </svg>
  );
}

export function SocialAuthModal({
  open,
  dismissible = false,
  initialError = null,
  initialStatus = null,
  onClose,
  onAuthenticated,
}: SocialAuthModalProps) {
  const [activeAction, setActiveAction] = useState<ActiveAuthAction>(null);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(initialStatus);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);

  useEffect(() => {
    if (initialError) {
      setErrorMessage(initialError);
      setStatusMessage(null);
    }
  }, [initialError]);

  useEffect(() => {
    if (initialStatus) {
      setStatusMessage(initialStatus);
      setErrorMessage(null);
    }
  }, [initialStatus]);

  useEffect(() => {
    if (!open || !dismissible || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, dismissible, onClose]);

  if (!open) return null;

  const isBusy = activeAction !== null;

  const applyAuthResult = (result: AuthActionResult, fallbackSuccess: string) => {
    if (result.ok && result.redirecting) {
      setErrorMessage(null);
      setStatusMessage(result.message || 'Redirecting to Google...');
      return;
    }
    if (result.ok && result.session) {
      setErrorMessage(null);
      setStatusMessage(result.message || fallbackSuccess);
      const session = result.session;
      setTimeout(() => onAuthenticated(session), 350);
      return;
    }
    setStatusMessage(null);
    setErrorMessage(result.error || 'Sign-in could not be completed right now.');
  };

  const handleGoogle = async () => {
    setActiveAction('google');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await signInWithGoogle();
      applyAuthResult(result, 'Signed in with Google.');
    } catch {
      setErrorMessage('Google sign-in failed. Please try again.');
    } finally {
      setActiveAction(null);
    }
  };

  const handleFacebook = async () => {
    setActiveAction('facebook');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await signInWithFacebook();
      applyAuthResult(result, 'Signed in with Facebook.');
    } catch {
      setErrorMessage('Facebook login failed. Please try again.');
    } finally {
      setActiveAction(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActiveAction('email');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await signInWithEmailPassword(email, password);
      applyAuthResult(result, 'Signed in successfully.');
    } catch {
      setErrorMessage('Email sign-in failed. Please try again.');
    } finally {
      setActiveAction(null);
    }
  };

  const handleGuest = () => {
    setErrorMessage(null);
    const session = continueAsGuest();
    setStatusMessage('Continuing as guest...');
    setTimeout(() => onAuthenticated(session), 180);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to MusickaPH"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#000000]/95 backdrop-blur-md"
      onClick={() => {
        if (dismissible && onClose) onClose();
      }}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[#121212] border border-white/[0.1] p-6 space-y-5 shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        {dismissible && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="absolute top-4 right-4 p-2 rounded-full text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] transition-colors"
          >
            <X size={18} />
          </button>
        )}

        {/* Header */}
        <div className="flex flex-col items-center text-center pt-1 space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#FACC15]/15 border border-[#FACC15]/30 flex items-center justify-center text-[#FACC15]">
            <Music2 size={22} />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-white">Welcome to MusickaPH</h1>
            <p className="text-xs text-[#9CA3AF] mt-1">
              Sign in to keep your playlists and listening history ready across devices.
            </p>
          </div>
        </div>

        {/* Social Auth Actions */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleGoogle()}
            className="w-full py-3 px-4 rounded-2xl bg-[#1A1A1A] hover:bg-[#222222] disabled:opacity-60 border border-white/[0.12] hover:border-[#FACC15]/40 text-sm font-semibold text-white flex items-center justify-center gap-3 transition-colors"
          >
            {activeAction === 'google' ? (
              <Loader2 size={17} className="animate-spin text-[#FACC15]" />
            ) : (
              <GoogleIcon />
            )}
            <span>{activeAction === 'google' ? 'Connecting Google...' : 'Continue with Google'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleFacebook()}
            className="w-full py-3 px-4 rounded-2xl bg-[#1A1A1A] hover:bg-[#222222] disabled:opacity-60 border border-white/[0.12] hover:border-[#FACC15]/40 text-sm font-semibold text-white flex items-center justify-center gap-3 transition-colors"
          >
            {activeAction === 'facebook' ? (
              <Loader2 size={17} className="animate-spin text-[#FACC15]" />
            ) : (
              <FacebookIcon />
            )}
            <span>
              {activeAction === 'facebook' ? 'Connecting Facebook...' : 'Continue with Facebook'}
            </span>
          </button>
        </div>

        {/* Feedback Banners */}
        {errorMessage && (
          <div
            role="alert"
            className="rounded-2xl bg-amber-500/10 border border-[#FACC15]/30 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed"
          >
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2"
          >
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Optional Email/Password Divider */}
        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-white/[0.08]" />
          <span className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">or</span>
          <div className="h-px flex-1 bg-white/[0.08]" />
        </div>

        {/* Collapsible Email/Password Form */}
        <div className="space-y-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setShowEmailForm((prev) => !prev)}
            aria-expanded={showEmailForm}
            className="w-full py-2.5 px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Continue with Email</span>
            {showEmailForm ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          {showEmailForm && (
            <form onSubmit={handleEmailSubmit} className="space-y-2.5 pt-0.5">
              <div>
                <label htmlFor="auth-email" className="block text-[11px] font-medium text-zinc-300 mb-1">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#1A1A1A] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FACC15]/60"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-[11px] font-medium text-zinc-300 mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="At least 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#1A1A1A] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FACC15]/60"
                />
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="w-full py-2.5 rounded-full bg-[#FACC15] hover:bg-amber-300 disabled:opacity-60 text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {activeAction === 'email' && <Loader2 size={15} className="animate-spin" />}
                <span>{activeAction === 'email' ? 'Signing in...' : 'Sign in with Email'}</span>
              </button>
            </form>
          )}
        </div>

        {/* Guest Bypass */}
        <button
          type="button"
          disabled={isBusy}
          onClick={handleGuest}
          className="w-full py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#FACC15] transition-colors"
        >
          Continue as Guest
        </button>
      </div>
    </div>
  );
}

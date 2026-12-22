import { KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { resolveApiUrl } from '../config/api';

export const INVITE_STORAGE_KEY = 'musicka_beta_invite_verified_v1';

export function isInviteVerified(): boolean {
  try {
    const raw = localStorage.getItem(INVITE_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { verified?: boolean; code?: string };
    return Boolean(parsed?.verified && parsed?.code);
  } catch {
    return false;
  }
}

interface InviteGateModalProps {
  onVerified: (code: string) => void;
}

export function InviteGateModal({ onVerified }: InviteGateModalProps) {
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned) {
      setError('Enter your beta invite code.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(resolveApiUrl('/api/verify-invite'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ code: cleaned }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        error?: string;
        remainingUses?: number;
      };

      if (!res.ok || !data.valid) {
        setError(data.error || 'Invalid or expired invite code.');
        return;
      }

      try {
        localStorage.setItem(
          INVITE_STORAGE_KEY,
          JSON.stringify({ verified: true, code: cleaned, verifiedAt: Date.now() })
        );
      } catch {
        // Ignore storage errors
      }
      onVerified(cleaned);
    } catch {
      setError('Could not verify invite code. Check your internet connection.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Beta Invite Gate"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#000000]"
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#121212] border border-white/[0.1] p-6 space-y-5 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-300/30 flex items-center justify-center text-amber-300 shrink-0">
            <KeyRound size={20} />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-white">MusickaPH Beta</h1>
            <p className="text-xs text-[#9CA3AF]">Enter an invite code to continue</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="beta-invite-code" className="block text-xs font-medium text-zinc-300 mb-1.5">
              Invite Code
            </label>
            <input
              id="beta-invite-code"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter invite code"
              className="w-full px-4 py-3 rounded-2xl bg-[#1A1A1A] border border-white/[0.1] text-sm font-mono tracking-wider text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-300/60"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <ShieldCheck size={15} />
                <span>Unlock Beta</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

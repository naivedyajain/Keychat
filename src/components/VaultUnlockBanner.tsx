import { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { useAppStore } from '../state/useAppStore';

export function VaultUnlockBanner() {
  const vaultLocked = useAppStore((s) => s.vaultLocked);
  const unlockVault = useAppStore((s) => s.unlockVault);

  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  if (!vaultLocked) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase) return;
    setUnlocking(true);
    setError(null);
    try {
      const ok = await unlockVault(passphrase);
      if (ok) {
        setPassphrase('');
      } else {
        setError('Incorrect passphrase. Please try again.');
      }
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="mx-auto mb-5 max-w-2xl rounded-2xl border border-amber-300/80 bg-amber-50/90 p-4 dark:border-amber-500/40 dark:bg-amber-950/30">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
          <Lock className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-sm font-semibold text-amber-950 dark:text-amber-100">
            Your API keys are encrypted
          </h3>
          <p className="mt-0.5 text-xs text-amber-900/80 dark:text-amber-200/80">
            Enter your passphrase once for this browser session to unlock your saved keys.
          </p>
          <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="password"
              value={passphrase}
              onChange={(e) => {
                setPassphrase(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter passphrase"
              className="h-9 flex-1 rounded-xl border border-amber-300 bg-white px-3 text-sm text-slate-900 focus:outline-2 focus:outline-[#4338CA] dark:border-amber-500/40 dark:bg-[#0E1019] dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={unlocking || !passphrase}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#4338CA] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] disabled:opacity-50 whitespace-nowrap"
            >
              <Unlock className="h-3.5 w-3.5" />
              {unlocking ? 'Unlocking…' : 'Unlock keys'}
            </button>
          </form>
          {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}

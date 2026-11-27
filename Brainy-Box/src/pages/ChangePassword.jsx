import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, ArrowLeft, Eye, EyeOff, Lock, KeyRound } from 'lucide-react';
import { changePassword } from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import { useToast } from '../components/Toast.jsx';

export default function ChangePassword() {
  const navigate = useNavigate();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (next.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (next !== confirm) {
      toast.error('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      await changePassword(current, next);
      toast.success('Password updated');
      setCurrent('');
      setNext('');
      setConfirm('');
      navigate(-1);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <TopBar
        title="Change password"
        subtitle="Update the password used to sign in to BrainyBox"
        right={
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
          >
            <ArrowLeft size={13} />
            Back
          </button>
        }
      />

      <div className="mx-auto max-w-lg">
        <section className="glass rounded-2xl p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/30">
              <KeyRound size={16} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Update your password
              </h2>
              <p className="text-[11px] text-slate-500">
                Sessions stay valid for 7 days after a password change.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <Field label="Current password">
              <PasswordInput
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                show={show}
                setShow={setShow}
                autoFocus
              />
            </Field>
            <Field label="New password" hint="At least 8 characters">
              <PasswordInput
                value={next}
                onChange={(e) => setNext(e.target.value)}
                show={show}
                setShow={setShow}
              />
            </Field>
            <Field label="Confirm new password">
              <PasswordInput
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                show={show}
                setShow={setShow}
              />
            </Field>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !current || !next || !confirm}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
            >
              {busy ? <Spinner size={14} /> : <Save size={14} />}
              Update password
            </button>
          </div>
        </section>
      </div>
    </form>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>{label}</span>
      {children}
      {hint && (
        <span className="text-[10px] font-normal text-slate-500">{hint}</span>
      )}
    </label>
  );
}

function PasswordInput({ value, onChange, show, setShow, autoFocus }) {
  return (
    <div className="relative">
      <Lock
        size={13}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
      />
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        autoFocus={autoFocus}
        className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        required
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        title={show ? 'Hide' : 'Show'}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
      >
        {show ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

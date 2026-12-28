import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, GraduationCap, Lock, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/Sidebar';
import type { UserRole } from '../types';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: { theme: string; size: string; width: number; text: string; shape: string }
          ) => void;
        };
      };
    };
  }
}

interface LoginViewProps {
  googleClientId?: string | null;
  backendConnected: boolean;
  onLogin: (payload: {
    email: string;
    password: string;
    role: UserRole;
    name?: string;
    rollNo?: string;
  }) => Promise<void> | void;
  onGoogleLogin: (credential: string, preferredRole: UserRole) => Promise<void>;
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export function LoginView({
  googleClientId,
  backendConnected,
  onLogin,
  onGoogleLogin,
}: LoginViewProps) {
  const [role, setRole] = useState<UserRole>('faculty_coordinator');
  const [email, setEmail] = useState('coordinator.cse@demo-college.edu');
  const [password, setPassword] = useState('demo-phase2-local');
  const [showPassword, setShowPassword] = useState(false);
  const [studentName, setStudentName] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showSetupTip, setShowSetupTip] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  const switchRole = (next: UserRole) => {
    setRole(next);
    setAuthError(null);
    if (next === 'faculty_coordinator') {
      setEmail('coordinator.cse@demo-college.edu');
      setPassword('demo-phase2-local');
    } else {
      setEmail('student.demo@demo-college.edu');
      setPassword('student-demo');
    }
  };

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;

    const initButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (res) => {
          setAuthError(null);
          try {
            await onGoogleLogin(res.credential, role);
          } catch (err) {
            setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 374,
        text: 'continue_with',
        shape: 'rectangular',
      });
    };

    if (window.google?.accounts?.id) {
      initButton();
      return;
    }

    const existing = document.getElementById('gis-client-script');
    if (existing) {
      existing.addEventListener('load', initButton);
      return () => existing.removeEventListener('load', initButton);
    }

    const script = document.createElement('script');
    script.id = 'gis-client-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initButton;
    script.onerror = () => setAuthError('Could not load Google Sign-In script.');
    document.head.appendChild(script);
  }, [googleClientId, onGoogleLogin, role]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmitting(true);
    try {
      await onLogin({
        email: email.trim() || (role === 'student' ? 'student.demo@demo-college.edu' : 'coordinator.cse@demo-college.edu'),
        password,
        role,
        name: role === 'student' && studentName.trim() ? studentName.trim() : undefined,
        rollNo: role === 'student' && rollNo.trim() ? rollNo.trim().toUpperCase() : undefined,
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-full w-full items-center justify-center bg-[#f5f7fa] px-4 py-10">
      <div className="w-full max-w-[426px]">
        <div className="mb-6 flex items-center gap-3">
          <BrandMark size={34} />
          <div>
            <div className="text-[18px] font-bold tracking-[-0.02em] text-[#0f172a]">
              CertiVerify
            </div>
            <div className="text-[12.5px] text-[#64748b]">
              Modern Certificate Approval &amp; Student Portal
            </div>
          </div>
        </div>

        <div className="soft-card p-6">
          {/* 2-Role Segmented Switcher */}
          <div
            role="tablist"
            aria-label="Account role"
            className="grid grid-cols-2 gap-1 rounded-[10px] border border-[#e5e9f0] bg-[#f1f5f9] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={role === 'faculty_coordinator'}
              onClick={() => switchRole('faculty_coordinator')}
              className={`flex h-[36px] items-center justify-center gap-1.5 rounded-[7px] text-[12.5px] font-semibold transition-all ${
                role === 'faculty_coordinator'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              <ShieldCheck size={14} className={role === 'faculty_coordinator' ? 'text-[#2563eb]' : ''} />
              Faculty Coordinator
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'student'}
              onClick={() => switchRole('student')}
              className={`flex h-[36px] items-center justify-center gap-1.5 rounded-[7px] text-[12.5px] font-semibold transition-all ${
                role === 'student'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              <GraduationCap size={15} className={role === 'student' ? 'text-[#2563eb]' : ''} />
              Student Portal
            </button>
          </div>

          <h1 className="mt-5 text-[17px] font-bold text-[#0f172a]">
            {role === 'faculty_coordinator' ? 'Faculty sign in' : 'Student sign in'}
          </h1>
          <p className="mt-1 text-[12.5px] text-[#64748b]">
            {role === 'faculty_coordinator'
              ? 'Review certificates, verify policy checks, and send approved notices.'
              : 'Upload certificates, get instant AI pre-check tips, track your to-do list, and read faculty mails.'}
          </p>

          {/* Google Sign-In Section */}
          <div className="mt-4">
            {googleClientId ? (
              <div ref={googleBtnRef} className="flex min-h-[40px] justify-center" />
            ) : (
              <button
                type="button"
                onClick={() => setShowSetupTip((v) => !v)}
                className="flex h-[42px] w-full items-center justify-center gap-2.5 rounded-[9px] border border-[#cbd5e1] bg-white px-4 text-[13.5px] font-semibold text-[#1e293b] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:bg-[#f8fafc]"
              >
                <GoogleIcon />
                <span>Continue with Google</span>
              </button>
            )}

            {showSetupTip && !googleClientId && (
              <div className="mt-2.5 rounded-[8px] border border-[#dbeafe] bg-[#eff6ff] p-3 text-[11.5px] leading-[1.45] text-[#1e40af]">
                <strong>One-time setup to activate Google Sign-In:</strong>
                <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                  <li>Open Google Cloud Console → <em>APIs &amp; Services → Credentials → Create OAuth Client ID (Web)</em>.</li>
                  <li>Add <code className="rounded bg-white/80 px-1">http://localhost:8000</code> and <code className="rounded bg-white/80 px-1">http://localhost:5173</code> under Authorized JavaScript origins.</li>
                  <li>Paste the Client ID as <code className="rounded bg-white/80 px-1">GOOGLE_CLIENT_ID=...</code> in <code className="rounded bg-white/80 px-1">.env</code> and restart the server.</li>
                </ol>
              </div>
            )}

            {authError && (
              <div className="mt-2 rounded-[8px] border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
                {authError}
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="my-4 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#94a3b8]">
            <div className="h-[1px] flex-1 bg-[#e2e8f0]" />
            <span>{role === 'faculty_coordinator' ? 'or faculty email' : 'or student email'}</span>
            <div className="h-[1px] flex-1 bg-[#e2e8f0]" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label htmlFor="login-email" className="mb-1 block text-[12px] font-medium text-[#334155]">
                {role === 'faculty_coordinator' ? 'Institutional email' : 'Student email (used for notices)'}
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={role === 'student' ? 'you@college.edu' : 'coordinator.cse@demo-college.edu'}
                className="h-[38px] w-full rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] px-3 text-[13px] text-[#0f172a] focus:bg-white"
              />
              {role === 'student' && (
                <p className="mt-1 text-[11px] text-[#64748b]">
                  Every upload links to this email — faculty rejection / re-upload mails auto-fill this address.
                </p>
              )}
            </div>

            {role === 'student' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="student-name" className="mb-1 block text-[12px] font-medium text-[#334155]">
                    Full Name <span className="text-[#94a3b8]">(opt)</span>
                  </label>
                  <input
                    id="student-name"
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="e.g. Shaik Sameer"
                    className="h-[36px] w-full rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] px-3 text-[12.5px] text-[#0f172a] focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="student-roll" className="mb-1 block text-[12px] font-medium text-[#334155]">
                    Roll No <span className="text-[#94a3b8]">(opt)</span>
                  </label>
                  <input
                    id="student-roll"
                    type="text"
                    value={rollNo}
                    onChange={(e) => setRollNo(e.target.value)}
                    placeholder="e.g. 22CSE045"
                    className="h-[36px] w-full rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] px-3 font-mono text-[12px] text-[#0f172a] focus:bg-white"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="login-pass" className="mb-1 block text-[12px] font-medium text-[#334155]">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-pass"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-[38px] w-full rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] pl-3 pr-10 font-mono text-[12.5px] text-[#0f172a] focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#64748b] hover:bg-[#e2e8f0]/60 hover:text-[#0f172a]"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex h-[40px] w-full items-center justify-center rounded-[9px] bg-[#2563eb] text-[13.5px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.3)] hover:bg-[#1d4ed8] disabled:opacity-60"
            >
              {submitting
                ? 'Signing in...'
                : role === 'faculty_coordinator'
                ? 'Enter Faculty Workbench'
                : 'Enter Student Portal'}
            </button>
          </form>

          <div className="mt-4 flex items-center gap-2 rounded-[8px] border border-[#e5e9f0] bg-[#f8fafc] p-2.5 text-[11.5px] text-[#64748b]">
            <Lock size={13} className="shrink-0 text-[#2563eb]" />
            <span>
              {backendConnected
                ? 'Backend API connected — RBAC, RAG, AI tips & SMTP mail ready.'
                : 'Backend server offline — run start.bat to enable Live API, OCR & SMTP.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

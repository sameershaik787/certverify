import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Clock,
  FileText,
  Home,
  Lightbulb,
  LogIn,
  LogOut,
  Mail,
  MailOpen,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import { ApiError, api } from '../api';
import { BrandMark } from '../components/Sidebar';
import { DecisionBadge } from '../components/StatusBadge';
import type {
  AiSuggestion,
  CertificateRecord,
  EvaluationResult,
  PolicyCitation,
  StudentNotification,
} from '../types';

type StudentTab = 'dashboard' | 'submissions' | 'todo' | 'mails' | 'policy';

interface StudentPortalPageProps {
  token: string;
  studentEmail: string;
  studentName: string;
  rollNo?: string | null;
  backendConnected: boolean;
  onSignOut: () => void;
  onAuthExpired: () => void;
  onToast: (msg: string) => void;
}

interface CustomTodo {
  id: string;
  label: string;
  done: boolean;
}

const DEFAULT_PREP_ITEMS: { id: string; title: string; detail: string }[] = [
  {
    id: 'prep-name',
    title: 'Match your full name with the department roster',
    detail: 'Avoid nicknames or abbreviated initials when enrolling with external issuers.',
  },
  {
    id: 'prep-scan',
    title: 'Upload the original PDF or a sharp, uncropped photo',
    detail: 'Ensure all four corners, dates, credential ID, and issuing logos are clearly readable.',
  },
  {
    id: 'prep-sig',
    title: 'Confirm signature, badge, or official seal is visible',
    detail: 'Unsigned or watermarked draft certificates are automatically routed for re-upload.',
  },
  {
    id: 'prep-size',
    title: 'Keep file size under 10 MB (PDF, JPG, or PNG)',
    detail: 'Export compressed photos only if text stays crisp at 100% zoom.',
  },
  {
    id: 'prep-issuer',
    title: 'Verify issuer eligibility in Policy Helper (RAG)',
    detail: 'Check whether your organization is among the 130+ pre-approved issuers before submitting.',
  },
];

function SuggestionCard({ s }: { s: AiSuggestion }) {
  const tone =
    s.severity === 'pass'
      ? {
          wrap: 'border-[#bbf7d0] bg-[#f0fdf4]',
          icon: <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#16a34a]" />,
          title: 'text-[#14532d]',
          pill: 'bg-white text-[#15803d] ring-[#bbf7d0]',
        }
      : s.severity === 'warning'
      ? {
          wrap: 'border-[#fde68a] bg-[#fffbeb]',
          icon: <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#d97706]" />,
          title: 'text-[#78350f]',
          pill: 'bg-white text-[#b45309] ring-[#fde68a]',
        }
      : {
          wrap: 'border-[#bfdbfe] bg-[#eff6ff]',
          icon: <Lightbulb size={16} className="mt-0.5 shrink-0 text-[#2563eb]" />,
          title: 'text-[#1e3a8a]',
          pill: 'bg-white text-[#1d4ed8] ring-[#bfdbfe]',
        };

  return (
    <div className={`rounded-[10px] border p-3 ${tone.wrap}`}>
      <div className="flex items-start gap-2.5">
        {tone.icon}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-[12.5px] font-semibold ${tone.title}`}>{s.title}</span>
            {s.policyRef && (
              <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ring-1 ${tone.pill}`}>
                {s.policyRef}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] leading-[1.45] text-[#334155]">{s.message}</p>
          <p className="mt-1.5 text-[11.5px] font-medium text-[#0f172a]">
            Next step: <span className="font-normal text-[#475569]">{s.fixStep}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

function formatDateShort(iso?: string) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function StudentPortalPage({
  token,
  studentEmail,
  studentName,
  rollNo,
  backendConnected,
  onSignOut,
  onAuthExpired,
  onToast,
}: StudentPortalPageProps) {
  const [tab, setTab] = useState<StudentTab>('dashboard');
  const [records, setRecords] = useState<CertificateRecord[]>([]);
  const [evaluations, setEvaluations] = useState<Record<string, EvaluationResult>>({});
  const [notifications, setNotifications] = useState<StudentNotification[]>([]);
  const [approvedIssuerCount, setApprovedIssuerCount] = useState(130);
  const [extractorMode, setExtractorMode] = useState<'gemini_vision' | 'local_ocr' | 'manual_fallback'>('local_ocr');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [reuploadTarget, setReuploadTarget] = useState<CertificateRecord | null>(null);
  const [latestUpload, setLatestUpload] = useState<{
    record: CertificateRecord;
    suggestions: AiSuggestion[];
  } | null>(null);
  const [previewRecord, setPreviewRecord] = useState<CertificateRecord | null>(null);
  const [selectedMail, setSelectedMail] = useState<StudentNotification | null>(null);

  // Persistent per-student To-Do state
  const storageKey = `certiverify_student_todos_${studentEmail.toLowerCase()}`;
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [customTodos, setCustomTodos] = useState<CustomTodo[]>([]);
  const [newTodoText, setNewTodoText] = useState('');

  // Policy RAG Q&A
  const [ragQuestion, setRagQuestion] = useState('');
  const [ragAnswer, setRagAnswer] = useState('');
  const [ragCitations, setRagCitations] = useState<PolicyCitation[]>([]);
  const [ragMode, setRagMode] = useState<'gemini_rag' | 'extractive_rag'>('extractive_rag');
  const [ragBusy, setRagBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          checkedIds?: Record<string, boolean>;
          customTodos?: CustomTodo[];
        };
        setCheckedIds(parsed.checkedIds ?? {});
        setCustomTodos(parsed.customTodos ?? []);
      }
    } catch {
      // ignore corrupt cache
    }
  }, [storageKey]);

  const persistTodos = (nextChecked: Record<string, boolean>, nextCustom: CustomTodo[]) => {
    setCheckedIds(nextChecked);
    setCustomTodos(nextCustom);
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ checkedIds: nextChecked, customTodos: nextCustom })
      );
    } catch {
      // ignore quota
    }
  };

  const refreshState = useCallback(async () => {
    if (!backendConnected) {
      setLoading(false);
      return;
    }
    try {
      const data = await api.getStudentState(token);
      setRecords(data.records);
      setEvaluations(data.evaluations);
      setNotifications(data.notifications);
      setApprovedIssuerCount(data.approvedIssuerCount);
      setExtractorMode(data.extractorMode);
      setSelectedMail((curr) =>
        curr && data.notifications.some((n) => n.id === curr.id)
          ? data.notifications.find((n) => n.id === curr.id) ?? null
          : data.notifications[0] ?? null
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      onToast(err instanceof Error ? err.message : 'Could not load student dashboard.');
    } finally {
      setLoading(false);
    }
  }, [backendConnected, token, onAuthExpired, onToast]);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  const handleUploadFile = async (file: File) => {
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!['.pdf', '.png', '.jpg', '.jpeg'].includes(ext)) {
      onToast('Please upload a PDF, JPG, or PNG certificate.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onToast('File exceeds the 10 MB limit.');
      return;
    }
    if (!backendConnected) {
      onToast('Start the FastAPI backend (start.bat) to upload & get AI suggestions.');
      return;
    }

    setUploading(true);
    try {
      const res = await api.uploadCertificate(
        file,
        'google_form',
        token,
        reuploadTarget?.id ?? null
      );
      setLatestUpload({ record: res.record, suggestions: res.suggestions });
      setReuploadTarget(null);
      await refreshState();
      onToast(res.message);
      setTab('dashboard');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      onToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const triggerReupload = (cert: CertificateRecord) => {
    setReuploadTarget(cert);
    setTab('dashboard');
    setTimeout(() => {
      fileInputRef.current?.click();
    }, 120);
  };

  const handleOpenMail = async (mail: StudentNotification) => {
    setSelectedMail(mail);
    if (!mail.read && backendConnected) {
      try {
        await api.markNotificationRead(mail.id, token);
        setNotifications((prev) =>
          prev.map((n) => (n.id === mail.id ? { ...n, read: true } : n))
        );
      } catch {
        // leave unread if offline
      }
    }
  };

  const handleAskPolicy = async (preset?: string) => {
    const q = (preset ?? ragQuestion).trim();
    if (!q) return;
    if (preset) setRagQuestion(preset);
    if (!backendConnected) {
      onToast('Start the FastAPI backend to search the Policy Handbook.');
      return;
    }
    setRagBusy(true);
    try {
      const res = await api.ragQuery(q, token, 4);
      setRagAnswer(res.answer);
      setRagCitations(res.citations);
      setRagMode(res.mode);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      onToast(err instanceof Error ? err.message : 'Policy query failed.');
    } finally {
      setRagBusy(false);
    }
  };

  // KPI counts
  const pendingCount = records.filter((r) => r.decision === 'PENDING').length;
  const approvedCount = records.filter((r) => r.decision === 'APPROVED').length;
  const actionRecords = records.filter(
    (r) => r.decision === 'REJECTED' || r.decision === 'REUPLOAD_REQUESTED'
  );
  const unreadMailCount = notifications.filter((n) => !n.read).length;

  // Build auto-generated + custom To-Do items
  const autoActionTodos = useMemo(() => {
    const items: {
      id: string;
      badge: string;
      badgeTone: string;
      title: string;
      detail: string;
      cert?: CertificateRecord;
    }[] = [];

    for (const r of actionRecords) {
      items.push({
        id: `fix-${r.id}`,
        badge: r.decision === 'REJECTED' ? 'Rejected' : 'Re-upload',
        badgeTone: 'bg-[#fef2f2] text-[#b91c1c] ring-[#fecaca]',
        title: `Re-upload fixed copy for ${r.extracted.title || r.fileName} (${r.id})`,
        detail: r.decisionNote || 'Faculty coordinator requested a corrected certificate.',
        cert: r,
      });
    }

    for (const r of records) {
      if (r.decision === 'APPROVED') continue;
      for (const s of r.aiSuggestions ?? []) {
        if (s.severity === 'warning') {
          items.push({
            id: `ai-${r.id}-${s.title}`,
            badge: 'AI Tip',
            badgeTone: 'bg-[#fffbeb] text-[#b45309] ring-[#fde68a]',
            title: `${s.title} (${r.id})`,
            detail: s.fixStep,
            cert: r,
          });
        }
      }
    }

    return items;
  }, [actionRecords, records]);

  const totalTodoCount =
    autoActionTodos.length + DEFAULT_PREP_ITEMS.length + customTodos.length;
  const doneTodoCount =
    autoActionTodos.filter((t) => checkedIds[t.id]).length +
    DEFAULT_PREP_ITEMS.filter((t) => checkedIds[t.id]).length +
    customTodos.filter((t) => t.done).length;
  const todoProgress =
    totalTodoCount > 0 ? Math.round((doneTodoCount / totalTodoCount) * 100) : 0;

  const navItems: { key: StudentTab; label: string; Icon: typeof Home; dot?: number }[] = [
    { key: 'dashboard', label: 'Dashboard', Icon: Home },
    { key: 'submissions', label: 'My Submissions', Icon: FileText, dot: actionRecords.length || undefined },
    { key: 'todo', label: 'To-Do Checklist', Icon: CheckSquare, dot: totalTodoCount - doneTodoCount > 0 ? totalTodoCount - doneTodoCount : undefined },
    { key: 'mails', label: 'Mails & Notices', Icon: Mail, dot: unreadMailCount || undefined },
    { key: 'policy', label: 'Policy Helper (RAG)', Icon: BookOpen },
  ];

  const tabTitles: Record<StudentTab, string> = {
    dashboard: 'Student Dashboard',
    submissions: 'My Submissions',
    todo: 'To-Do Checklist',
    mails: 'Mails & Notices',
    policy: 'Policy Helper (RAG)',
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#f5f7fa] text-[#0f172a]">
      {/* Clean slim icon-rail sidebar matching faculty console */}
      <aside className="flex h-full w-[70px] shrink-0 flex-col items-center justify-between border-r border-[#e8ecf2] bg-white py-4">
        <div className="flex w-full flex-col items-center gap-6">
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            title="CertiVerify — Student Portal"
            className="transition-transform hover:scale-105"
          >
            <BrandMark size={34} />
          </button>

          <nav className="flex w-full flex-col items-center gap-1.5" aria-label="Student navigation">
            {navItems.map(({ key, label, Icon, dot }) => {
              const active = tab === key;
              return (
                <div key={key} className="relative flex w-full justify-center">
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2563eb]"
                    />
                  )}
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    title={label}
                    aria-label={label}
                    className={`relative flex h-11 w-11 items-center justify-center rounded-[11px] transition-all ${
                      active
                        ? 'bg-[#eff6ff] text-[#2563eb]'
                        : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                    }`}
                  >
                    <Icon size={19} strokeWidth={active ? 2.2 : 1.75} />
                    {dot !== undefined && (
                      <span
                        className={`absolute right-2 top-2 h-2 w-2 rounded-full ring-2 ring-white ${
                          key === 'mails' || key === 'submissions' ? 'bg-[#ef4444]' : 'bg-[#2563eb]'
                        }`}
                      />
                    )}
                  </button>
                </div>
              );
            })}
          </nav>
        </div>

        <div className="flex w-full flex-col items-center gap-1.5">
          <div className="mb-1.5 h-[1px] w-8 bg-[#e8ecf2]" />
          <button
            type="button"
            onClick={onSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#64748b] transition-colors hover:bg-[#fef2f2] hover:text-[#ef4444]"
          >
            <LogOut size={17} strokeWidth={1.8} />
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean Top Header */}
        <header className="flex h-[64px] shrink-0 items-center justify-between border-b border-[#e8ecf2] bg-white/95 px-6 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-[17px] font-bold tracking-[-0.02em] text-[#0f172a]">
              {tabTitles[tab]}
            </h1>
            <span className="rounded-md border border-[#bfdbfe] bg-[#eff6ff] px-2.5 py-0.5 text-[11px] font-semibold text-[#2563eb]">
              Student Portal
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={refreshState}
              title="Refresh status"
              aria-label="Refresh status"
              className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-[#e5e9f0] bg-white text-[#475569] transition-colors hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a]"
            >
              <RefreshCw size={15} />
            </button>
            <div className="mx-0.5 hidden h-5 w-[1px] bg-[#e5e9f0] sm:block" />
            <button
              type="button"
              onClick={() => {
                setReuploadTarget(null);
                fileInputRef.current?.click();
              }}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-[10px] bg-[#2563eb] px-4 text-[12.5px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.28)] transition-all hover:bg-[#1d4ed8]"
            >
              <UploadCloud size={15} />
              <span>Upload</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              title={`${studentEmail} — Login / Sign up / Switch role`}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-[10px] border border-[#e2e8f0] bg-white px-3.5 text-[12.5px] font-semibold text-[#334155] transition-all hover:border-[#2563eb]/40 hover:bg-[#eff6ff] hover:text-[#2563eb]"
            >
              <LogIn size={14} strokeWidth={2} />
              <span className="hidden sm:inline">Login / Sign up</span>
            </button>
          </div>
        </header>

        {/* Hidden shared file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleUploadFile(f);
            e.target.value = '';
          }}
        />

        <main className="flex-1 overflow-y-auto px-6 py-5">
          {loading ? (
            <div className="py-16 text-center text-[13px] text-[#64748b]">
              Loading your student portal...
            </div>
          ) : (
            <div className="mx-auto max-w-[1280px] space-y-5">
              {/* ==================== TAB 1: DASHBOARD ==================== */}
              {tab === 'dashboard' && (
                <>
                  {/* Action Required Banner when rejected/re-upload exists */}
                  {actionRecords.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#fecaca] bg-[#fef2f2] px-4 py-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[#dc2626]" />
                        <div>
                          <div className="text-[13px] font-bold text-[#991b1b]">
                            Action required on {actionRecords.length} certificate{actionRecords.length > 1 ? 's' : ''}
                          </div>
                          <div className="text-[12px] text-[#b91c1c]">
                            {actionRecords[0].id}: {actionRecords[0].decisionNote || 'Faculty coordinator asked for a corrected copy.'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setTab('mails')}
                          className="rounded-[8px] border border-[#fecaca] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#991b1b] hover:bg-[#fee2e2]"
                        >
                          Read Mail
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerReupload(actionRecords[0])}
                          className="rounded-[8px] bg-[#dc2626] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#b91c1c]"
                        >
                          Re-upload Fixed Copy
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 4 KPI Summary Cards */}
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {[
                      {
                        label: 'Total Submitted',
                        value: records.length,
                        sub: 'Linked to your email',
                        color: 'text-[#0f172a]',
                        icon: <FileText size={16} className="text-[#2563eb]" />,
                      },
                      {
                        label: 'Pending Review',
                        value: pendingCount,
                        sub: 'In faculty queue',
                        color: 'text-[#d97706]',
                        icon: <Clock size={16} className="text-[#f59e0b]" />,
                      },
                      {
                        label: 'Approved',
                        value: approvedCount,
                        sub: 'Synced to credit sheet',
                        color: 'text-[#16a34a]',
                        icon: <CheckCircle2 size={16} className="text-[#16a34a]" />,
                      },
                      {
                        label: 'Action Needed',
                        value: actionRecords.length,
                        sub: `${unreadMailCount} unread mail${unreadMailCount === 1 ? '' : 's'}`,
                        color: actionRecords.length > 0 ? 'text-[#dc2626]' : 'text-[#0f172a]',
                        icon: <AlertTriangle size={16} className={actionRecords.length > 0 ? 'text-[#ef4444]' : 'text-[#94a3b8]'} />,
                      },
                    ].map((k) => (
                      <div key={k.label} className="soft-card p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-medium text-[#64748b]">{k.label}</span>
                          {k.icon}
                        </div>
                        <div className={`mt-2 text-[26px] font-bold tracking-[-0.02em] ${k.color}`}>
                          {k.value}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#94a3b8]">{k.sub}</div>
                      </div>
                    ))}
                  </div>

                  {/* Upload + AI Suggestions Split */}
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                    {/* Upload Dropzone */}
                    <div className="soft-card p-5 lg:col-span-6">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <h2 className="text-[14.5px] font-bold text-[#0f172a]">
                            {reuploadTarget
                              ? `Re-upload fixed copy for ${reuploadTarget.id}`
                              : 'Upload Certificate for Instant AI Pre-Check'}
                          </h2>
                          <p className="text-[12px] text-[#64748b]">
                            Auto-linked to <span className="font-mono text-[#2563eb]">{studentEmail}</span> so faculty emails reach you directly.
                          </p>
                        </div>
                        {reuploadTarget && (
                          <button
                            type="button"
                            onClick={() => setReuploadTarget(null)}
                            className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9]"
                            title="Cancel re-upload target"
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>

                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragActive(true);
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragActive(false);
                          const f = e.dataTransfer.files?.[0];
                          if (f) handleUploadFile(f);
                        }}
                        onClick={() => fileInputRef.current?.click()}
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-[12px] border-2 border-dashed px-6 py-8 text-center transition-colors ${
                          dragActive
                            ? 'border-[#2563eb] bg-[#eff6ff]'
                            : 'border-[#cbd5e1] bg-[#f8fafc] hover:border-[#2563eb]/60 hover:bg-[#eff6ff]/40'
                        }`}
                      >
                        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#2563eb] shadow-sm ring-1 ring-[#e2e8f0]">
                          <UploadCloud size={22} />
                        </div>
                        <div className="text-[13.5px] font-semibold text-[#0f172a]">
                          {uploading
                            ? 'Scanning certificate & running AI pre-check...'
                            : 'Drop PDF, JPG, or PNG here — or click to browse'}
                        </div>
                        <div className="mt-1 text-[11.5px] text-[#64748b]">
                          Max 10 MB · {approvedIssuerCount} pre-approved issuers · Engine:{' '}
                          <span className="font-mono text-[#334155]">
                            {extractorMode === 'gemini_vision'
                              ? 'Gemini Vision'
                              : extractorMode === 'local_ocr'
                              ? 'Local OCR + Policy RAG'
                              : 'Manual Fallback'}
                          </span>
                        </div>
                      </div>

                      {/* Quick Checklist Progress Strip */}
                      <div className="mt-4 flex items-center justify-between gap-3 rounded-[9px] border border-[#e5e9f0] bg-[#f8fafc] px-3.5 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between text-[11.5px] font-semibold text-[#334155]">
                            <span>To-Do readiness</span>
                            <span className="tabular-nums text-[#2563eb]">
                              {doneTodoCount} / {totalTodoCount} ({todoProgress}%)
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#e2e8f0]">
                            <div
                              className="h-full rounded-full bg-[#2563eb] transition-all"
                              style={{ width: `${todoProgress}%` }}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab('todo')}
                          className="shrink-0 rounded-[7px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#0f172a] hover:bg-[#f1f5f9]"
                        >
                          Open To-Do
                        </button>
                      </div>
                    </div>

                    {/* Instant AI Suggestions Panel */}
                    <div className="soft-card p-5 lg:col-span-6">
                      <div className="mb-3 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Sparkles size={16} className="text-[#2563eb]" />
                          <h2 className="text-[14.5px] font-bold text-[#0f172a]">
                            AI Pre-Check Suggestions
                          </h2>
                        </div>
                        {latestUpload && (
                          <span className="rounded-full bg-[#eff6ff] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#2563eb]">
                            {latestUpload.record.id}
                          </span>
                        )}
                      </div>

                      {(() => {
                        const activeSuggestions =
                          latestUpload?.suggestions ?? records[0]?.aiSuggestions ?? [];
                        const activeLabel = latestUpload?.record ?? records[0];
                        if (!activeLabel || activeSuggestions.length === 0) {
                          return (
                            <div className="flex min-h-[210px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[#e2e8f0] bg-[#f8fafc] p-6 text-center">
                              <Sparkles size={22} className="mb-2 text-[#94a3b8]" />
                              <div className="text-[13px] font-semibold text-[#334155]">
                                Upload a certificate to get instant AI guidance
                              </div>
                              <p className="mt-1 max-w-[330px] text-[12px] text-[#64748b]">
                                We check issuer approval, dates, signature visibility, scan clarity, and cite the exact college policy rule before your faculty reviews it.
                              </p>
                            </div>
                          );
                        }
                        return (
                          <div className="max-h-[260px] space-y-2.5 overflow-y-auto pr-1">
                            {activeSuggestions.map((s, idx) => (
                              <SuggestionCard key={`${s.title}-${idx}`} s={s} />
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Recent Submissions Table + Latest Mails preview */}
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                    <div className="soft-card overflow-hidden lg:col-span-8">
                      <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3">
                        <h3 className="text-[13.5px] font-bold text-[#0f172a]">
                          Recent Submissions
                        </h3>
                        <button
                          type="button"
                          onClick={() => setTab('submissions')}
                          className="text-[12px] font-semibold text-[#2563eb] hover:underline"
                        >
                          View all →
                        </button>
                      </div>
                      {records.length === 0 ? (
                        <div className="px-5 py-10 text-center text-[12.5px] text-[#64748b]">
                          No certificates uploaded yet. Drop your first certificate above!
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[12.5px]">
                            <thead className="bg-[#f8fafc] text-[11px] uppercase tracking-[0.04em] text-[#64748b]">
                              <tr>
                                <th className="px-4 py-2.5 font-semibold">ID</th>
                                <th className="px-4 py-2.5 font-semibold">Certificate</th>
                                <th className="px-4 py-2.5 font-semibold">Status</th>
                                <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#e5e9f0]">
                              {records.slice(0, 5).map((r) => (
                                <tr key={r.id} className="hover:bg-[#f8fafc]">
                                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11.5px] font-semibold text-[#334155]">
                                    {r.id}
                                  </td>
                                  <td className="px-4 py-2.5">
                                    <div className="font-semibold text-[#0f172a]">
                                      {r.extracted.title || r.fileName}
                                    </div>
                                    <div className="text-[11px] text-[#64748b]">
                                      {r.extracted.issuer || 'Issuer pending'} · {formatDateShort(r.uploadedAt)}
                                    </div>
                                  </td>
                                  <td className="px-4 py-2.5">
                                    <DecisionBadge decision={r.decision} />
                                  </td>
                                  <td className="px-4 py-2.5 text-right">
                                    {r.decision === 'REJECTED' || r.decision === 'REUPLOAD_REQUESTED' ? (
                                      <button
                                        type="button"
                                        onClick={() => triggerReupload(r)}
                                        className="rounded-md bg-[#ef4444] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#dc2626]"
                                      >
                                        Re-upload
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setPreviewRecord(r)}
                                        className="rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:bg-[#f1f5f9]"
                                      >
                                        Inspect
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div className="soft-card overflow-hidden lg:col-span-4">
                      <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3">
                        <h3 className="text-[13.5px] font-bold text-[#0f172a]">
                          Latest Mails
                          {unreadMailCount > 0 && (
                            <span className="ml-2 rounded-full bg-[#ef4444] px-1.5 py-0.5 text-[10px] font-bold text-white">
                              {unreadMailCount}
                            </span>
                          )}
                        </h3>
                        <button
                          type="button"
                          onClick={() => setTab('mails')}
                          className="text-[12px] font-semibold text-[#2563eb] hover:underline"
                        >
                          Inbox →
                        </button>
                      </div>
                      <div className="divide-y divide-[#e5e9f0]">
                        {notifications.length === 0 ? (
                          <div className="px-5 py-10 text-center text-[12px] text-[#64748b]">
                            Faculty approval, rejection, and re-upload emails appear here automatically.
                          </div>
                        ) : (
                          notifications.slice(0, 3).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                handleOpenMail(m);
                                setTab('mails');
                              }}
                              className={`block w-full px-4 py-3 text-left transition-colors hover:bg-[#f8fafc] ${
                                !m.read ? 'bg-[#eff6ff]/60' : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className={`truncate text-[12px] ${!m.read ? 'font-bold text-[#0f172a]' : 'font-medium text-[#334155]'}`}>
                                  {m.subject}
                                </span>
                                {!m.read && <span className="h-2 w-2 shrink-0 rounded-full bg-[#2563eb]" />}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#64748b]">
                                {m.certId} · {formatDateShort(m.createdAt)}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* ==================== TAB 2: MY SUBMISSIONS ==================== */}
              {tab === 'submissions' && (
                <div className="soft-card overflow-hidden">
                  <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3.5">
                    <div>
                      <h2 className="text-[14.5px] font-bold text-[#0f172a]">
                        My Certificate Submissions ({records.length})
                      </h2>
                      <p className="text-[12px] text-[#64748b]">
                        Click any submission to view its status timeline and AI suggestions.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setReuploadTarget(null);
                        fileInputRef.current?.click();
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[#2563eb] px-3 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
                    >
                      <UploadCloud size={14} />
                      New Upload
                    </button>
                  </div>

                  {records.length === 0 ? (
                    <div className="px-5 py-16 text-center text-[13px] text-[#64748b]">
                      No submissions yet. Upload a certificate to get started.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[12.5px]">
                        <thead className="bg-[#f8fafc] text-[11px] uppercase tracking-[0.04em] text-[#64748b]">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Ref ID</th>
                            <th className="px-4 py-2.5 font-semibold">Title / File</th>
                            <th className="px-4 py-2.5 font-semibold">Issuer</th>
                            <th className="px-4 py-2.5 font-semibold">AI Check</th>
                            <th className="px-4 py-2.5 font-semibold">Faculty Decision</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e5e9f0]">
                          {records.map((r) => {
                            const ev = evaluations[r.id];
                            return (
                              <tr key={r.id} className="hover:bg-[#f8fafc]">
                                <td className="whitespace-nowrap px-4 py-3 font-mono text-[11.5px] font-semibold text-[#334155]">
                                  {r.id}
                                  {r.reuploadOfId && (
                                    <span className="ml-1.5 rounded bg-[#eff6ff] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#2563eb]">
                                      Resubmitted
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-[#0f172a]">
                                    {r.extracted.title || r.fileName}
                                  </div>
                                  <div className="text-[11px] text-[#64748b]">
                                    {r.extracted.cert_type} · {formatDateShort(r.uploadedAt)}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-[#334155]">
                                  {r.extracted.issuer || '—'}
                                </td>
                                <td className="px-4 py-3">
                                  <span
                                    className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                      ev?.verdict === 'PASS_CANDIDATE'
                                        ? 'bg-[#dcfce7] text-[#15803d]'
                                        : ev?.verdict === 'NEEDS_REVIEW'
                                        ? 'bg-[#fef3c7] text-[#b45309]'
                                        : 'bg-[#fee2e2] text-[#b91c1c]'
                                    }`}
                                  >
                                    {ev?.verdict === 'PASS_CANDIDATE'
                                      ? 'Looks Good'
                                      : ev?.verdict === 'NEEDS_REVIEW'
                                      ? 'Check Tips'
                                      : 'Needs Fix'}
                                  </span>
                                </td>
                                <td className="px-4 py-3">
                                  <DecisionBadge decision={r.decision} />
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setPreviewRecord(r)}
                                      className="rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#334155] hover:bg-[#f1f5f9]"
                                    >
                                      Details
                                    </button>
                                    {(r.decision === 'REJECTED' || r.decision === 'REUPLOAD_REQUESTED') && (
                                      <button
                                        type="button"
                                        onClick={() => triggerReupload(r)}
                                        className="rounded-md bg-[#ef4444] px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-[#dc2626]"
                                      >
                                        Re-upload
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ==================== TAB 3: TO-DO CHECKLIST ==================== */}
              {tab === 'todo' && (
                <div className="space-y-5">
                  <div className="soft-card p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-[15px] font-bold text-[#0f172a]">
                          Personal Verification To-Do Checklist
                        </h2>
                        <p className="text-[12px] text-[#64748b]">
                          Combines faculty re-upload requests, AI coaching fixes, and pre-submission quality checks. Saved automatically for{' '}
                          <span className="font-mono text-[#2563eb]">{studentEmail}</span>.
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="text-[22px] font-bold text-[#2563eb]">{todoProgress}%</div>
                        <div className="text-[11px] text-[#64748b]">
                          {doneTodoCount} of {totalTodoCount} completed
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e2e8f0]">
                      <div
                        className="h-full rounded-full bg-[#2563eb] transition-all"
                        style={{ width: `${todoProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Auto-generated Action Items */}
                  {autoActionTodos.length > 0 && (
                    <div className="soft-card p-5">
                      <h3 className="mb-3 text-[13.5px] font-bold text-[#0f172a]">
                        Action Required &amp; AI Coaching Fixes
                      </h3>
                      <div className="space-y-2.5">
                        {autoActionTodos.map((item) => {
                          const done = Boolean(checkedIds[item.id]);
                          return (
                            <div
                              key={item.id}
                              className={`flex items-start justify-between gap-3 rounded-[9px] border p-3 transition-colors ${
                                done
                                  ? 'border-[#e5e9f0] bg-[#f8fafc] opacity-70'
                                  : 'border-[#e2e8f0] bg-white'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  persistTodos(
                                    { ...checkedIds, [item.id]: !done },
                                    customTodos
                                  )
                                }
                                className="flex flex-1 items-start gap-2.5 text-left"
                              >
                                {done ? (
                                  <CheckSquare size={18} className="mt-0.5 shrink-0 text-[#16a34a]" />
                                ) : (
                                  <Square size={18} className="mt-0.5 shrink-0 text-[#94a3b8]" />
                                )}
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${item.badgeTone}`}>
                                      {item.badge}
                                    </span>
                                    <span className={`text-[12.5px] font-semibold ${done ? 'line-through text-[#64748b]' : 'text-[#0f172a]'}`}>
                                      {item.title}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-[12px] text-[#475569]">{item.detail}</p>
                                </div>
                              </button>
                              {item.cert && (
                                <button
                                  type="button"
                                  onClick={() => triggerReupload(item.cert!)}
                                  className="shrink-0 rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563eb] hover:bg-[#eff6ff]"
                                >
                                  Re-upload
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Standard Pre-submission Quality Checklist */}
                  <div className="soft-card p-5">
                    <h3 className="mb-3 text-[13.5px] font-bold text-[#0f172a]">
                      Before You Upload — Quality Checklist
                    </h3>
                    <div className="space-y-2">
                      {DEFAULT_PREP_ITEMS.map((item) => {
                        const done = Boolean(checkedIds[item.id]);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              persistTodos(
                                { ...checkedIds, [item.id]: !done },
                                customTodos
                              )
                            }
                            className={`flex w-full items-start gap-2.5 rounded-[9px] border p-3 text-left transition-colors ${
                              done
                                ? 'border-[#bbf7d0] bg-[#f0fdf4]'
                                : 'border-[#e5e9f0] bg-white hover:bg-[#f8fafc]'
                            }`}
                          >
                            {done ? (
                              <CheckSquare size={18} className="mt-0.5 shrink-0 text-[#16a34a]" />
                            ) : (
                              <Square size={18} className="mt-0.5 shrink-0 text-[#94a3b8]" />
                            )}
                            <div>
                              <div className={`text-[12.5px] font-semibold ${done ? 'line-through text-[#15803d]' : 'text-[#0f172a]'}`}>
                                {item.title}
                              </div>
                              <div className="text-[11.5px] text-[#64748b]">{item.detail}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Personal Custom Reminders */}
                  <div className="soft-card p-5">
                    <h3 className="mb-3 text-[13.5px] font-bold text-[#0f172a]">
                      My Custom Reminders
                    </h3>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = newTodoText.trim();
                        if (!text) return;
                        const next = [
                          ...customTodos,
                          { id: `custom-${Date.now()}`, label: text, done: false },
                        ];
                        persistTodos(checkedIds, next);
                        setNewTodoText('');
                      }}
                      className="mb-3 flex gap-2"
                    >
                      <input
                        value={newTodoText}
                        onChange={(e) => setNewTodoText(e.target.value)}
                        placeholder="Add a reminder (e.g., Download signed NPTEL PDF on Friday)..."
                        className="h-[38px] flex-1 rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] px-3 text-[12.5px] focus:bg-white"
                      />
                      <button
                        type="submit"
                        className="inline-flex h-[38px] items-center gap-1 rounded-[8px] bg-[#2563eb] px-3.5 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8]"
                      >
                        <Plus size={15} />
                        Add
                      </button>
                    </form>
                    {customTodos.length === 0 ? (
                      <p className="text-[12px] text-[#94a3b8]">No custom reminders yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {customTodos.map((t) => (
                          <div
                            key={t.id}
                            className="flex items-center justify-between gap-2 rounded-[8px] border border-[#e5e9f0] bg-[#f8fafc] px-3 py-2"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                persistTodos(
                                  checkedIds,
                                  customTodos.map((x) =>
                                    x.id === t.id ? { ...x, done: !x.done } : x
                                  )
                                )
                              }
                              className="flex items-center gap-2 text-left text-[12.5px]"
                            >
                              {t.done ? (
                                <CheckSquare size={16} className="text-[#16a34a]" />
                              ) : (
                                <Square size={16} className="text-[#94a3b8]" />
                              )}
                              <span className={t.done ? 'line-through text-[#64748b]' : 'text-[#0f172a]'}>
                                {t.label}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                persistTodos(
                                  checkedIds,
                                  customTodos.filter((x) => x.id !== t.id)
                                )
                              }
                              className="text-[#94a3b8] hover:text-[#ef4444]"
                              title="Remove reminder"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== TAB 4: MAILS & NOTICES ==================== */}
              {tab === 'mails' && (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="soft-card overflow-hidden lg:col-span-5">
                    <div className="border-b border-[#e5e9f0] px-4 py-3">
                      <h2 className="text-[14px] font-bold text-[#0f172a]">
                        Inbox ({notifications.length})
                      </h2>
                      <p className="font-mono text-[11px] text-[#64748b]">{studentEmail}</p>
                    </div>
                    <div className="max-h-[540px] divide-y divide-[#e5e9f0] overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="px-5 py-12 text-center text-[12.5px] text-[#64748b]">
                          No emails yet. Decisions sent by your faculty coordinator will show up here automatically.
                        </div>
                      ) : (
                        notifications.map((m) => {
                          const active = selectedMail?.id === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => handleOpenMail(m)}
                              className={`block w-full px-4 py-3.5 text-left transition-colors ${
                                active
                                  ? 'bg-[#eff6ff]'
                                  : !m.read
                                  ? 'bg-white hover:bg-[#f8fafc]'
                                  : 'bg-[#f8fafc]/60 hover:bg-[#f1f5f9]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  {m.read ? (
                                    <MailOpen size={14} className="shrink-0 text-[#94a3b8]" />
                                  ) : (
                                    <Mail size={14} className="shrink-0 text-[#2563eb]" />
                                  )}
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                      m.actionType === 'APPROVED'
                                        ? 'bg-[#dcfce7] text-[#15803d]'
                                        : m.actionType === 'REJECTED'
                                        ? 'bg-[#fee2e2] text-[#b91c1c]'
                                        : 'bg-[#fef3c7] text-[#b45309]'
                                    }`}
                                  >
                                    {m.actionType.replace('_', ' ')}
                                  </span>
                                </div>
                                <span className="text-[10.5px] text-[#94a3b8]">
                                  {formatDateShort(m.createdAt)}
                                </span>
                              </div>
                              <div className={`mt-1.5 line-clamp-2 text-[12.5px] ${!m.read ? 'font-bold text-[#0f172a]' : 'font-medium text-[#334155]'}`}>
                                {m.subject}
                              </div>
                              <div className="mt-0.5 font-mono text-[10.5px] text-[#64748b]">
                                Ref: {m.certId}
                                {m.policyRef ? ` · ${m.policyRef}` : ''}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="soft-card p-6 lg:col-span-7">
                    {!selectedMail ? (
                      <div className="flex min-h-[300px] flex-col items-center justify-center text-center text-[#64748b]">
                        <Mail size={26} className="mb-2 text-[#cbd5e1]" />
                        <p className="text-[13px]">Select a message on the left to read it.</p>
                      </div>
                    ) : (
                      <div>
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e5e9f0] pb-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  selectedMail.actionType === 'APPROVED'
                                    ? 'bg-[#dcfce7] text-[#15803d]'
                                    : selectedMail.actionType === 'REJECTED'
                                    ? 'bg-[#fee2e2] text-[#b91c1c]'
                                    : 'bg-[#fef3c7] text-[#b45309]'
                                }`}
                              >
                                {selectedMail.actionType.replace('_', ' ')}
                              </span>
                              {selectedMail.policyRef && (
                                <span className="rounded bg-[#eff6ff] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#2563eb] ring-1 ring-[#bfdbfe]">
                                  {selectedMail.policyRef}
                                </span>
                              )}
                            </div>
                            <h3 className="mt-2 text-[16px] font-bold text-[#0f172a]">
                              {selectedMail.subject}
                            </h3>
                            <div className="mt-1 text-[11.5px] text-[#64748b]">
                              To: <span className="font-mono text-[#334155]">{selectedMail.recipientEmail}</span> · {formatDateShort(selectedMail.createdAt)}
                            </div>
                          </div>
                          {(selectedMail.actionType === 'REJECTED' ||
                            selectedMail.actionType === 'REUPLOAD_REQUESTED') && (
                            <button
                              type="button"
                              onClick={() => {
                                const target = records.find((r) => r.id === selectedMail.certId);
                                if (target) triggerReupload(target);
                                else {
                                  setReuploadTarget(null);
                                  fileInputRef.current?.click();
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#2563eb] px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8]"
                            >
                              <UploadCloud size={14} />
                              Re-upload Fixed Copy
                            </button>
                          )}
                        </div>

                        <pre className="mt-4 whitespace-pre-wrap font-sans text-[13px] leading-[1.65] text-[#1e293b]">
                          {selectedMail.body}
                        </pre>

                        {selectedMail.reasonCodes.length > 0 && (
                          <div className="mt-5 border-t border-[#e5e9f0] pt-3">
                            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748b]">
                              Flagged Rule Codes
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedMail.reasonCodes.map((rc) => (
                                <span
                                  key={rc}
                                  className="rounded bg-[#f1f5f9] px-2 py-0.5 font-mono text-[10.5px] text-[#475569]"
                                >
                                  {rc}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== TAB 5: POLICY HELPER (RAG) ==================== */}
              {tab === 'policy' && (
                <div className="soft-card p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="flex items-center gap-2 text-[15px] font-bold text-[#0f172a]">
                        <BookOpen size={17} className="text-[#2563eb]" />
                        Ask the Academic Policy Handbook (RAG)
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[#64748b]">
                        Ask any question about minimum internship duration, approved issuers, signature rules, or resubmission steps.
                      </p>
                    </div>
                    <span className="rounded bg-[#eff6ff] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#2563eb]">
                      {ragMode === 'gemini_rag' ? 'Gemini RAG' : 'Hybrid BM25+TF-IDF'}
                    </span>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAskPolicy();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      value={ragQuestion}
                      onChange={(e) => setRagQuestion(e.target.value)}
                      placeholder="e.g., How many weeks are required for an internship certificate?"
                      className="h-[42px] flex-1 rounded-[9px] border border-[#cbd5e1] bg-[#f8fafc] px-3.5 text-[13px] focus:bg-white"
                    />
                    <button
                      type="submit"
                      disabled={ragBusy}
                      className="inline-flex h-[42px] items-center gap-1.5 rounded-[9px] bg-[#2563eb] px-4 text-[13px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
                    >
                      <Send size={14} />
                      {ragBusy ? 'Searching...' : 'Ask Handbook'}
                    </button>
                  </form>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {[
                      'Minimum internship weeks required?',
                      'Do Oracle/AWS certifications need a roll number?',
                      'What if my signature or seal is missing?',
                      'How do I re-upload a rejected certificate?',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleAskPolicy(preset)}
                        className="rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1 text-[11.5px] font-medium text-[#334155] hover:border-[#bfdbfe] hover:bg-[#eff6ff] hover:text-[#2563eb]"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  {ragAnswer && (
                    <div className="mt-5 space-y-3">
                      <div className="rounded-[10px] border border-[#dbeafe] bg-[#eff6ff] p-4">
                        <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.04em] text-[#1d4ed8]">
                          Grounded Answer
                        </div>
                        <p className="text-[13px] leading-[1.6] text-[#1e293b]">{ragAnswer}</p>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {ragCitations.map((c) => (
                          <div
                            key={c.chunkId}
                            className="rounded-[10px] border border-[#e5e9f0] bg-[#f8fafc] p-3.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#2563eb] ring-1 ring-[#e2e8f0]">
                                {c.section}
                              </span>
                              <span className="font-mono text-[10.5px] text-[#64748b]">
                                {c.fileName} · p.{c.page}
                              </span>
                            </div>
                            <p className="mt-1.5 text-[12px] leading-[1.5] text-[#334155]">
                              “{c.quote}”
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Slide-over Certificate Details + AI Suggestions Drawer */}
      {previewRecord && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0f172a]/35 backdrop-blur-[1px]"
          onClick={() => setPreviewRecord(null)}
        >
          <div
            className="flex h-full w-full max-w-[500px] flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3.5">
              <div>
                <div className="font-mono text-[12px] font-bold text-[#2563eb]">
                  {previewRecord.id}
                </div>
                <div className="text-[14px] font-bold text-[#0f172a]">
                  {previewRecord.extracted.title || previewRecord.fileName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f1f5f9]"
              >
                <XCircle size={18} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {/* Status Timeline */}
              <div className="rounded-[10px] border border-[#e5e9f0] bg-[#f8fafc] p-3.5">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.04em] text-[#64748b]">
                  Verification Progress
                </div>
                <div className="grid grid-cols-4 gap-1 text-center text-[10.5px] font-semibold">
                  <div className="rounded bg-[#dcfce7] py-1 text-[#15803d]">1. Submitted</div>
                  <div className="rounded bg-[#dcfce7] py-1 text-[#15803d]">2. AI Check</div>
                  <div
                    className={`rounded py-1 ${
                      previewRecord.decision === 'PENDING'
                        ? 'bg-[#fef3c7] text-[#b45309]'
                        : 'bg-[#dcfce7] text-[#15803d]'
                    }`}
                  >
                    3. Review
                  </div>
                  <div
                    className={`rounded py-1 ${
                      previewRecord.decision === 'APPROVED'
                        ? 'bg-[#dcfce7] text-[#15803d]'
                        : previewRecord.decision === 'REJECTED' ||
                          previewRecord.decision === 'REUPLOAD_REQUESTED'
                        ? 'bg-[#fee2e2] text-[#b91c1c]'
                        : 'bg-[#e2e8f0] text-[#64748b]'
                    }`}
                  >
                    4. Final
                  </div>
                </div>
              </div>

              {previewRecord.hasUploadedFile && backendConnected && (
                <div className="overflow-hidden rounded-[10px] border border-[#e5e9f0] bg-[#f1f5f9]">
                  {previewRecord.mimeType === 'application/pdf' ? (
                    <iframe
                      title={previewRecord.fileName}
                      src={api.fileUrl(previewRecord.id, token)}
                      className="h-[260px] w-full"
                    />
                  ) : (
                    <img
                      src={api.fileUrl(previewRecord.id, token)}
                      alt={previewRecord.fileName}
                      className="max-h-[260px] w-full object-contain"
                    />
                  )}
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-[#0f172a]">
                  <Sparkles size={15} className="text-[#2563eb]" />
                  AI Pre-Check Suggestions
                </div>
                <div className="space-y-2">
                  {(previewRecord.aiSuggestions ?? []).length === 0 ? (
                    <p className="text-[12px] text-[#64748b]">No AI suggestions recorded.</p>
                  ) : (
                    previewRecord.aiSuggestions?.map((s, i) => (
                      <SuggestionCard key={`${s.title}-${i}`} s={s} />
                    ))
                  )}
                </div>
              </div>
            </div>

            {(previewRecord.decision === 'REJECTED' ||
              previewRecord.decision === 'REUPLOAD_REQUESTED') && (
              <div className="border-t border-[#e5e9f0] p-4">
                <button
                  type="button"
                  onClick={() => {
                    const target = previewRecord;
                    setPreviewRecord(null);
                    triggerReupload(target);
                  }}
                  className="flex h-[40px] w-full items-center justify-center gap-2 rounded-[9px] bg-[#2563eb] text-[13px] font-semibold text-white hover:bg-[#1d4ed8]"
                >
                  <UploadCloud size={15} />
                  Re-upload Fixed Copy
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { ExternalLink, Mail, Send, X } from 'lucide-react';
import type { RuleCode } from '../types';

export interface EmailComposerSeed {
  certId: string;
  actionType: 'REJECTED' | 'REUPLOAD_REQUESTED';
  to: string;
  subject: string;
  body: string;
  reasonCodes: RuleCode[];
}

interface EmailComposerModalProps {
  seed: EmailComposerSeed | null;
  mailSendMode: 'smtp' | 'gmail_api' | 'gmail_compose_fallback';
  backendConnected: boolean;
  onClose: () => void;
  onSendMail: (payload: {
    certId: string;
    to: string;
    subject: string;
    body: string;
    reasonCodes: RuleCode[];
  }) => Promise<{ sent: boolean; message: string }>;
  onOpenGmailClient: (to: string, subject: string, body: string) => void;
}

/**
 * Ready-to-send composer triggered immediately after clicking Reject or Request Re-upload.
 * Approver simply reviews the pre-filled Subject/Info/Re-upload steps and clicks Send Mail.
 */
export function EmailComposerModal({
  seed,
  mailSendMode,
  backendConnected,
  onClose,
  onSendMail,
  onOpenGmailClient,
}: EmailComposerModalProps) {
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'info' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (seed) {
      setTo(seed.to);
      setSubject(seed.subject);
      setBody(seed.body);
      setStatusMsg(null);
      setSending(false);
    }
  }, [seed]);

  if (!seed) return null;

  const isReject = seed.actionType === 'REJECTED';
  const directReady = backendConnected && (mailSendMode === 'smtp' || mailSendMode === 'gmail_api');

  const handleSend = async () => {
    if (!to.trim() || !to.includes('@')) {
      setStatusMsg({ tone: 'err', text: 'Please enter a valid student email address.' });
      return;
    }
    setSending(true);
    setStatusMsg(null);
    try {
      const res = await onSendMail({
        certId: seed.certId,
        to: to.trim(),
        subject: subject.trim(),
        body,
        reasonCodes: seed.reasonCodes,
      });
      if (res.sent) {
        setStatusMsg({ tone: 'ok', text: res.message });
        window.setTimeout(onClose, 900);
      } else {
        setStatusMsg({ tone: 'info', text: res.message });
      }
    } catch (err) {
      setStatusMsg({ tone: 'err', text: err instanceof Error ? err.message : 'Failed to send email.' });
    } finally {
      setSending(false);
    }
  };

  const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    to.trim()
  )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-[620px] overflow-hidden rounded-[14px] border border-[#e5e9f0] bg-white shadow-[0_24px_60px_rgba(15,23,42,0.22)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-[10px] ${
                isReject ? 'bg-[#fef2f2] text-[#ef4444]' : 'bg-[#fffbeb] text-[#f59e0b]'
              }`}
            >
              <Mail size={18} />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[#0f172a]">
                {isReject ? 'Send Rejection Notice' : 'Send Re-upload Request'}
              </h2>
              <p className="text-[12px] text-[#64748b]">
                Ready for {seed.certId} — review and click <strong>Send Mail</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <X size={17} />
          </button>
        </div>

        {/* Form */}
        <div className="space-y-3.5 p-5">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#334155]">
              To (Student email)
            </label>
            <input
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="student@college.edu"
              className="h-[38px] w-full rounded-[8px] border border-[#cbd5e1] bg-white px-3 text-[13px] text-[#0f172a]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#334155]">Subject</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="h-[38px] w-full rounded-[8px] border border-[#cbd5e1] bg-white px-3 text-[13px] font-medium text-[#0f172a]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#334155]">
              Message &amp; Instructions to Re-upload / Reappear
            </label>
            <textarea
              rows={9}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] p-3 text-[12.5px] leading-[1.55] text-[#0f172a]"
            />
          </div>

          <div
            className={`rounded-[8px] border px-3 py-2 text-[11.5px] leading-[1.4] ${
              directReady
                ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]'
                : 'border-[#dbeafe] bg-[#eff6ff] text-[#1d4ed8]'
            }`}
          >
            {directReady
              ? `Direct delivery active via ${mailSendMode === 'smtp' ? 'SMTP' : 'Gmail API'}. Clicking Send Mail delivers immediately to the student.`
              : 'Tip: Add SMTP_USER & SMTP_PASSWORD (Gmail App Password) in .env for 1-click background delivery — or click "Open in Gmail" below to send immediately from your Gmail account.'}
          </div>

          {statusMsg && (
            <div
              className={`rounded-[8px] border px-3 py-2 text-[12px] font-medium ${
                statusMsg.tone === 'ok'
                  ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]'
                  : statusMsg.tone === 'err'
                  ? 'border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]'
                  : 'border-[#fde68a] bg-[#fffbeb] text-[#b45309]'
              }`}
            >
              {statusMsg.text}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5e9f0] bg-[#f8fafc] px-5 py-3.5">
          <a
            href={gmailComposeUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onOpenGmailClient(to.trim(), subject, body)}
            className="inline-flex h-[38px] items-center gap-1.5 rounded-[8px] border border-[#cbd5e1] bg-white px-3.5 text-[12.5px] font-medium text-[#334155] hover:bg-[#f1f5f9]"
          >
            <ExternalLink size={14} />
            Open in Gmail
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-[38px] rounded-[8px] border border-[#cbd5e1] bg-white px-3.5 text-[12.5px] font-medium text-[#334155] hover:bg-[#f1f5f9]"
            >
              Close
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={handleSend}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-[8px] bg-[#2563eb] px-4 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.3)] hover:bg-[#1d4ed8] disabled:opacity-55"
            >
              <Send size={14} />
              {sending ? 'Sending...' : 'Send Mail'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

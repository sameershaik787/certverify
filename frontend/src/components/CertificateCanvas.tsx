import type { CertificateRecord, ExtractedFields } from '../types';

interface CertificateCanvasProps {
  record: CertificateRecord;
  fields: ExtractedFields;
  zoom: number;
  rotateDeg: number;
  showBoxes: boolean;
  uploadedFileUrl?: string | null;
}

/**
 * Displays real uploaded PDF/JPG/PNG files when attached, or renders a crisp
 * synthetic institutional certificate document for the 56-case eval benchmark.
 */
export function CertificateCanvas({
  record,
  fields,
  zoom,
  rotateDeg,
  showBoxes,
  uploadedFileUrl,
}: CertificateCanvasProps) {
  if (uploadedFileUrl) {
    return (
      <div className="relative flex min-h-[420px] w-full items-center justify-center overflow-hidden rounded-[6px] border border-[#e2e5ea] bg-[#e9ecef] p-4">
        <div className="absolute left-3 top-3 z-20 rounded-[4px] border border-[#a7f3d0] bg-[#ecfdf5] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#065f46]">
          real_upload · {record.fileName}
        </div>
        {record.mimeType === 'application/pdf' ? (
          <iframe
            title={record.fileName}
            src={uploadedFileUrl}
            className="h-[440px] w-full rounded-[4px] border border-[#cdd2da] bg-white"
          />
        ) : (
          <img
            src={uploadedFileUrl}
            alt={record.fileName}
            className="max-h-[430px] max-w-full rounded-[4px] border border-[#cdd2da] bg-white object-contain shadow-[0_4px_18px_rgba(17,24,39,0.14)] transition-transform duration-200"
            style={{ transform: `scale(${zoom}) rotate(${rotateDeg}deg)` }}
          />
        )}
        <div className="absolute bottom-2 left-3 right-3 z-20 flex items-center justify-between font-mono text-[10.5px] text-[#4b5563]">
          <span>
            {record.fileName} · {record.mimeType}
          </span>
          <span>sha256:{record.sha256Short}</span>
        </div>
      </div>
    );
  }

  const { visualVariant } = record;
  const totalRot = visualVariant.rotationDeg + rotateDeg;
  const isHorizontal = fields.cert_type === 'mooc' || fields.cert_type === 'hackathon';

  const boxClass = (tone: 'ok' | 'warn' | 'fail') => {
    if (!showBoxes) return '';
    if (tone === 'fail') return 'outline outline-2 outline-offset-2 outline-[#e11d48]/80 bg-[#fff1f2]/60';
    if (tone === 'warn') return 'outline outline-2 outline-offset-2 outline-[#d97706]/80 bg-[#fffbeb]/60';
    return 'outline outline-2 outline-offset-2 outline-[#1b365d]/60 bg-[#eef2f7]/50';
  };

  const docTypeBanner: Record<string, string> = {
    internship: 'CERTIFICATE OF INTERNSHIP',
    mooc: 'ONLINE COURSE COMPLETION',
    workshop: 'WORKSHOP PARTICIPATION',
    hackathon: 'CERTIFICATE OF ACHIEVEMENT',
  };

  const sigTone = fields.signature_present ? 'ok' : 'fail';
  const qualityWarn = fields.image_quality === 'blurry' || fields.image_quality === 'cropped';

  return (
    <div className="relative flex min-h-[420px] w-full items-center justify-center overflow-hidden rounded-[6px] border border-[#e2e5ea] bg-[#e9ecef] p-6">
      {/* Subtle blueprint grid backing */}
      <div
        className="pointer-events-none absolute inset-0 opacity-45"
        style={{
          backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />

      {qualityWarn && (
        <div className="absolute left-3 top-3 z-20 rounded-[4px] border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#92400e]">
          scan_flag: {fields.image_quality}
        </div>
      )}

      {/* Document paper */}
      <div
        className="relative z-10 bg-white text-[#111827] shadow-[0_6px_24px_rgba(17,24,39,0.14)] transition-transform duration-200"
        style={{
          width: isHorizontal ? 490 : 410,
          minHeight: isHorizontal ? 330 : 415,
          transform: `scale(${zoom}) rotate(${totalRot}deg)`,
          filter: `blur(${visualVariant.blurPx}px) contrast(${visualVariant.contrast})`,
          clipPath: visualVariant.cropHint ? 'polygon(0 0, 95% 0, 100% 94%, 0 100%)' : undefined,
        }}
      >
        <div
          className="h-full w-full p-5"
          style={{
            border: `2px solid ${visualVariant.accentHex}`,
          }}
        >
          <div
            className="flex h-full flex-col justify-between p-4"
            style={{
              border: '1px solid #d1d5db',
              minHeight: isHorizontal ? 286 : 370,
            }}
          >
            {/* Header */}
            <div className="text-center">
              <div
                className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em]"
                style={{ color: visualVariant.accentHex }}
              >
                {docTypeBanner[fields.cert_type] ?? 'CERTIFICATE'}
              </div>
              <div
                className={`mx-auto mt-1.5 inline-block rounded-[2px] px-2 text-[19px] font-bold tracking-[-0.015em] text-[#111827] ${boxClass(
                  'ok'
                )}`}
              >
                {fields.issuer}
              </div>
              <div className="mx-auto mt-2 h-[1px] w-24 bg-[#d1d5db]" />
            </div>

            {/* Body */}
            <div className="my-4 space-y-2.5 text-center">
              <div className="text-[11px] uppercase tracking-[0.12em] text-[#6b7280]">
                This is to certify that
              </div>
              <div
                className={`mx-auto inline-block rounded-[2px] px-2.5 py-0.5 text-[22px] font-semibold text-[#111827] ${boxClass(
                  'ok'
                )}`}
              >
                {fields.student_name || '—'}
              </div>
              <div className="font-mono text-[11px] text-[#4b5563]">
                Register / Roll ID:{' '}
                <span className={`rounded-[2px] px-1 font-semibold text-[#111827] ${boxClass('ok')}`}>
                  {fields.roll_no || '—'}
                </span>
              </div>
              <p className="mx-auto max-w-[360px] text-[12px] leading-[1.55] text-[#374151]">
                has successfully completed <span className="font-semibold text-[#111827]">{fields.title}</span>{' '}
                from{' '}
                <span className={`mx-0.5 inline-block rounded-[2px] px-1 font-mono text-[11px] font-medium ${boxClass('ok')}`}>
                  {fields.start_date}
                </span>{' '}
                to{' '}
                <span className={`mx-0.5 inline-block rounded-[2px] px-1 font-mono text-[11px] font-medium ${boxClass('ok')}`}>
                  {fields.end_date}
                </span>
                .
              </p>
              <div className="text-[11.5px] text-[#4b5563]">
                Recorded effort:{' '}
                <span className="font-mono font-semibold text-[#111827]">
                  {fields.cert_type === 'internship'
                    ? `${fields.duration_weeks} weeks`
                    : `${fields.duration_hours} hours`}
                </span>
              </div>
            </div>

            {/* Footer: Credential ID + Seal + Signature */}
            <div className="mt-4 flex items-end justify-between gap-2.5 border-t border-[#e5e7eb] pt-3">
              <div className="min-w-0 flex-1 text-left">
                <div className="font-mono text-[9.5px] uppercase tracking-[0.06em] text-[#6b7280]">
                  Credential ID
                </div>
                <div
                  className={`mt-0.5 inline-block max-w-full truncate rounded-[2px] px-1 font-mono text-[10.5px] font-semibold text-[#111827] ${boxClass(
                    'ok'
                  )}`}
                >
                  {fields.credential_id || 'NOT FOUND'}
                </div>
                <div className="mt-0.5 font-mono text-[8.5px] text-[#9ca3af]">
                  SYNTHETIC SAMPLE · NO PII
                </div>
              </div>

              {fields.seal_present && (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[#1b365d]/50 bg-[#eef2f7]/50 text-center font-mono text-[6.5px] font-semibold uppercase leading-tight text-[#1b365d]/80">
                  VERIFIED
                  <br />
                  SEAL
                </div>
              )}

              <div className={`w-[126px] shrink-0 rounded-[3px] p-1 text-center ${boxClass(sigTone)}`}>
                {fields.signature_present ? (
                  <div className="flex flex-col items-center">
                    <svg width="110" height="28" viewBox="0 0 110 28" aria-label="Synthetic signature">
                      <path
                        d="M8 21 C18 6, 26 24, 34 14 C40 8, 44 22, 54 15 C64 9, 76 19, 102 12"
                        stroke="#1b365d"
                        strokeWidth="1.8"
                        fill="none"
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="w-full border-t border-[#9ca3af] pt-0.5 text-[9.5px] text-[#4b5563]">
                      Authorized Signatory
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[3px] border border-dashed border-[#e11d48] bg-[#fff1f2] px-2 py-2 text-[9.5px] font-semibold text-[#9f1239]">
                    No signature detected
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* File footer metadata */}
      <div className="absolute bottom-2.5 left-3 right-3 z-20 flex items-center justify-between font-mono text-[10.5px] text-[#4b5563]">
        <span>
          {record.fileName} · {record.mimeType}
        </span>
        <span>sha256:{record.sha256Short}</span>
      </div>
    </div>
  );
}

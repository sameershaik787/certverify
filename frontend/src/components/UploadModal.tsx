import { useRef, useState } from 'react';
import { FileUp, Info, X } from 'lucide-react';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  backendConnected: boolean;
  extractorMode: 'gemini_vision' | 'local_ocr' | 'manual_fallback';
  onUpload: (file: File, source: 'google_form' | 'drive_drop' | 'manual_upload') => Promise<void>;
}

export function UploadModal({
  open,
  onClose,
  backendConnected,
  extractorMode,
  onUpload,
}: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<File | null>(null);
  const [source, setSource] = useState<'manual_upload' | 'google_form' | 'drive_drop'>('manual_upload');
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const pickFile = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) {
      setError('Unsupported file type. Upload a PDF, JPG, or PNG certificate.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File exceeds the 10 MB limit.');
      return;
    }
    setSelected(file);
  };

  const handleSubmit = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await onUpload(selected, source);
      setSelected(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/40 p-4 backdrop-blur-[1px]"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-[490px] overflow-hidden rounded-[8px] border border-[#cdd2da] bg-white shadow-[0_20px_50px_rgba(17,24,39,0.22)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#e2e5ea] px-4 py-3">
          <div>
            <h2 className="text-[14.5px] font-semibold text-[#111827]">Upload Certificate</h2>
            <p className="text-[11.5px] text-[#6b7280]">
              Stored separately from the frozen 56-case Phase 1 eval benchmark
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[5px] p-1 text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#111827]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {/* Status notice */}
          <div className="flex items-start gap-2 rounded-[6px] border border-[#e2e5ea] bg-[#f8f9fa] p-2.5 text-[11.5px] leading-[1.4] text-[#4b5563]">
            <Info size={14} className="mt-0.5 shrink-0 text-[#1b365d]" />
            <div>
              {backendConnected ? (
                extractorMode === 'gemini_vision' ? (
                  <span>
                    <strong className="text-[#15803d]">Live Vision AI enabled:</strong> uploaded files are extracted via Gemini Vision and verified by the Python rule engine.
                  </span>
                ) : extractorMode === 'local_ocr' ? (
                  <span>
                    <strong className="text-[#1d4ed8]">Local OCR active:</strong> real images are read automatically on-device (no API key needed) and validated against policy rules.
                  </span>
                ) : (
                  <span>
                    <strong className="text-[#0f172a]">Backend connected:</strong> real file is saved and previewed side-by-side. Set <code className="rounded bg-[#e2e8f0] px-1">GEMINI_API_KEY</code> in <code className="rounded bg-[#e2e8f0] px-1">.env</code> for Vision AI extraction.
                  </span>
                )
              ) : (
                <span>
                  <strong className="text-[#92400e]">Standalone browser mode:</strong> start FastAPI (<code className="rounded bg-[#e5e7eb] px-1">uvicorn app.main:app</code>) for persistent storage &amp; AI extraction. Uploaded file previews locally.
                </span>
              )}
            </div>
          </div>

          {/* Drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pickFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => inputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-[6px] border border-dashed px-4 py-8 text-center transition-colors ${
              dragOver
                ? 'border-[#1b365d] bg-[#eef2f7]'
                : 'border-[#cdd2da] bg-[#f8f9fa] hover:border-[#1b365d]/60'
            }`}
          >
            <FileUp size={22} className="text-[#1b365d]" />
            {selected ? (
              <>
                <div className="mt-2 font-mono text-[12.5px] font-medium text-[#111827]">
                  {selected.name}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#6b7280]">
                  {(selected.size / 1024).toFixed(1)} KB · click to replace
                </div>
              </>
            ) : (
              <>
                <div className="mt-2 text-[13px] font-medium text-[#111827]">
                  Click to choose a file or drag and drop
                </div>
                <div className="mt-0.5 text-[11.5px] text-[#6b7280]">
                  PDF, JPG, or PNG · maximum 10 MB
                </div>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
          </div>

          {/* Source channel */}
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#374151]">
              Ingestion source tag
            </label>
            <select
              value={source}
              onChange={(e) =>
                setSource(e.target.value as 'manual_upload' | 'google_form' | 'drive_drop')
              }
              className="h-[34px] w-full rounded-[5px] border border-[#cdd2da] bg-white px-2.5 text-[12.5px] text-[#111827]"
            >
              <option value="manual_upload">manual_upload (Coordinator desktop)</option>
              <option value="google_form">google_form (Student form intake)</option>
              <option value="drive_drop">drive_drop (Department Drive folder)</option>
            </select>
          </div>

          {error && (
            <div className="rounded-[5px] border border-[#fecdd3] bg-[#fff1f2] px-3 py-2 text-[12px] text-[#9f1239]">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#e2e5ea] bg-[#f8f9fa] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-[32px] rounded-[6px] border border-[#cdd2da] bg-white px-3 text-[12.5px] font-medium text-[#374151] hover:bg-[#f3f4f6]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selected || busy}
            onClick={handleSubmit}
            className="h-[34px] rounded-[8px] bg-[#2563eb] px-4 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-45"
          >
            {busy ? 'Uploading...' : 'Upload & Inspect'}
          </button>
        </div>
      </div>
    </div>
  );
}

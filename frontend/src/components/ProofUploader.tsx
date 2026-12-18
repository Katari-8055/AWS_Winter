/**
 * The proof photo: ask for a signed URL, PUT the file at storage, then hand the
 * key to the DELIVERED transition. Three steps, and if any of them fails the
 * claim stays IN_TRANSIT - a delivery is not delivered until its proof is in.
 *
 * The file never passes through the API, exactly as it will not with S3.
 */

import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, Upload } from 'lucide-react';
import { useUploadProof } from '../hooks/useApi.js';
import { Button } from './Button.jsx';
import { ErrorText } from './ErrorText.jsx';

/** Matches what the server accepts, so an obvious mistake is caught early. */
const ACCEPTED = ['image/jpeg', 'image/png'];
const MAX_BYTES = 5 * 1024 * 1024;

export function ProofUploader({ claimId, onDone }: { claimId: string; onDone?: () => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const upload = useUploadProof();

  const pick = (chosen: File | null) => {
    setLocalError(null);
    upload.reset();
    if (!chosen) {
      setFile(null);
      setPreview(null);
      return;
    }
    if (!ACCEPTED.includes(chosen.type)) {
      setLocalError(t('proof.wrongType'));
      return;
    }
    if (chosen.size > MAX_BYTES) {
      setLocalError(t('proof.tooBig'));
      return;
    }
    setFile(chosen);
    setPreview(URL.createObjectURL(chosen));
  };

  const send = () => {
    if (!file) return;
    upload.mutate(
      { claimId, file },
      {
        onSuccess: () => {
          setFile(null);
          setPreview(null);
          onDone?.();
        },
      },
    );
  };

  return (
    <div className="rounded-control border border-line bg-surface-sunk p-4">
      <p className="text-sm font-bold text-ink">{t('proof.title')}</p>
      <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{t('proof.hint')}</p>

      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          pick(e.target.files?.[0] ?? null);
        }}
      />

      {preview ? (
        <img
          src={preview}
          alt="The photo you are about to send as proof"
          className="mt-3 h-40 w-full rounded-control object-cover"
        />
      ) : null}

      {localError ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-accent-red">
          {localError}
        </p>
      ) : null}
      {upload.isError ? <ErrorText className="mt-3" error={upload.error} /> : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => input.current?.click()}
          disabled={upload.isPending}
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          {file ? t('proof.chooseAnother') : t('proof.choose')}
        </Button>
        {file ? (
          <Button onClick={send} busy={upload.isPending} busyLabel={t('proof.uploading')}>
            <Upload className="h-4 w-4" aria-hidden="true" />
            {t('proof.upload')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

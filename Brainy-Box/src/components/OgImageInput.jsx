import { useRef, useState } from 'react';
import { Upload, X, Image as ImageIcon } from 'lucide-react';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import { uploadPageImage, resolveAssetUrl } from '../api/client.js';

/**
 * Social preview / Open-Graph image picker. Three ways to set it:
 *   1. Upload a file to our server (click or drop)
 *   2. Paste an image URL
 *   3. "Use company logo" — one click to default to the store logo
 *
 * 1200×630 is the ideal OG ratio. Shows a live preview.
 */
export default function OgImageInput({
  value,
  onChange,
  companyLogoUrl,
  disabled,
}) {
  const toast = useToast();
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast.error('Please choose an image.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('Image must be under 8 MB.');
      return;
    }
    setUploading(true);
    try {
      const { url } = await uploadPageImage(file);
      onChange(url);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* URL + actions row */}
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          inputMode="url"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Paste an image URL or upload (1200×630)"
          disabled={disabled}
          className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
        >
          {uploading ? <Spinner size={12} /> : <Upload size={13} />} Upload
        </button>
        {value && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange('')}
            title="Clear"
            className="inline-flex items-center rounded-lg border border-slate-300 px-2.5 text-slate-500 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Use company logo */}
      {companyLogoUrl && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(companyLogoUrl)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400"
        >
          <ImageIcon size={13} /> Use company logo as default
        </button>
      )}

      {/* Preview */}
      {value && (
        // eslint-disable-next-line jsx-a11y/img-redundant-alt
        <img
          src={resolveAssetUrl(value)}
          alt="Social preview"
          className="mt-1 max-h-40 w-auto rounded-lg border border-slate-200 bg-slate-50 object-contain dark:border-slate-700 dark:bg-slate-800"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      )}
    </div>
  );
}

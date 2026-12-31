import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useConvexAuth } from '@convex-dev/auth/react';
import { isInApp, sendBlobToApp } from '../lib/appBridge';
import PagePreview from './PagePreview.jsx';
import {
  canPreviewWorkFile,
  spreadsheetPreviewFromArrayBuffer,
  syncWorkFilePreviewSplitClass,
  workFilePreviewKind,
  WORK_FILE_PREVIEW_OPEN_EVENT,
  WORK_FILE_PREVIEW_SPLIT_MEDIA,
} from './workFilePreview';
import './work.css';

/** A computer's browser reads PDF well by itself; phones, tablets and the app get page pictures. */
function readsPdf() {
  return !isInApp() && !window.matchMedia('(max-width: 900px), (pointer: coarse)').matches;
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.4 12s3.5-6 9.6-6 9.6 6 9.6 6-3.5 6-9.6 6-9.6-6-9.6-6Z" />
      <circle cx="12" cy="12" r="2.7" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

let nextWorkFilePreviewId = 0;

/**
 * A private file: preview without downloading, and download. Used by Công việc, Sổ văn bản, Hồ sơ công khai.
 * `asButtons` shows "Xem trước" / "Tải xuống" instead of the file name with icons.
 */
export default function PrivateFileLink({
  documentId,
  fileName,
  fileUrl,
  privateFile,
  className = '',
  children,
  // Another private file with the same /metadata + content pair (a submission's file bằng chứng).
  path = '',
  asButtons = false,
}) {
  const { fetchAccessToken } = useConvexAuth();
  const [busyAction, setBusyAction] = useState('');
  const [preview, setPreview] = useState(null);
  const [splitPreview, setSplitPreview] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia(WORK_FILE_PREVIEW_SPLIT_MEDIA).matches
  ));
  const closeButtonRef = useRef(null);
  const previewIdRef = useRef(`work-file-preview-${++nextWorkFilePreviewId}`);
  const kind = workFilePreviewKind(fileName);
  const canPreview = canPreviewWorkFile(fileName);
  const previewUrl = preview?.url || '';
  const previewOpen = Boolean(preview);
  // Stable for PagePreview: its pages load once.
  const loadPageRef = useRef(null);
  const [loadPageStable] = useState(() => (number) => loadPageRef.current(number));

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    if (!previewOpen) return undefined;
    const previewId = previewIdRef.current;
    const media = window.matchMedia(WORK_FILE_PREVIEW_SPLIT_MEDIA);
    const syncSplit = () => {
      const nextSplit = media.matches;
      setSplitPreview(nextSplit);
      syncWorkFilePreviewSplitClass(previewId, nextSplit);
    };
    const closeFromEscape = (event) => {
      if (event.key === 'Escape') {
        setPreview((current) => {
          if (current?.url) URL.revokeObjectURL(current.url);
          return null;
        });
      }
    };
    const closeIfOtherPreview = (event) => {
      if (event.detail === previewId) return;
      setPreview((current) => {
        if (current?.url) URL.revokeObjectURL(current.url);
        return null;
      });
    };
    const previousOverflow = window.document.body.style.overflow;
    window.document.body.style.overflow = 'hidden';
    syncSplit();
    media.addEventListener('change', syncSplit);
    window.addEventListener(WORK_FILE_PREVIEW_OPEN_EVENT, closeIfOtherPreview);
    window.dispatchEvent(new CustomEvent(WORK_FILE_PREVIEW_OPEN_EVENT, { detail: previewId }));
    window.addEventListener('keydown', closeFromEscape);
    window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => {
      syncWorkFilePreviewSplitClass(previewId, false);
      setSplitPreview(false);
      window.document.body.style.overflow = previousOverflow;
      media.removeEventListener('change', syncSplit);
      window.removeEventListener(WORK_FILE_PREVIEW_OPEN_EVENT, closeIfOtherPreview);
      window.removeEventListener('keydown', closeFromEscape);
    };
  }, [previewOpen]);

  if (!documentId || !privateFile) return null;

  const fetchFileBlob = async () => {
    const headers = new Headers();
    const token = await fetchAccessToken({ forceRefreshToken: false });
    if (!token) throw new Error('AUTH_REQUIRED');
    headers.set('Authorization', 'Bearer ' + token);
    const metadataResponse = await fetch(`${basePath}/metadata`, { headers, cache: 'no-store' });
    if (!metadataResponse.ok) {
      if ('caches' in window) {
        const cache = await window.caches.open('lvt-work-files-v1');
        for (const request of await cache.keys()) {
          if (new URL(request.url).pathname === basePath) await cache.delete(request);
        }
      }
      throw new Error(`FILE_METADATA_FAILED:${metadataResponse.status}`);
    }
    const metadata = await metadataResponse.json();
    const versionedURL = `${basePath}?v=${encodeURIComponent(metadata.fileVersion)}`;
    if ('caches' in window) {
      const cache = await window.caches.open('lvt-work-files-v1');
      const cached = await cache.match(versionedURL);
      if (cached) return cached.blob();
      const response = await fetch(basePath, { headers });
      if (!response.ok) throw new Error(`FILE_DOWNLOAD_FAILED:${response.status}`);
      await cache.put(versionedURL, response.clone());
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname === basePath && request.url !== new URL(versionedURL, window.location.origin).href) {
          await cache.delete(request);
        }
      }
      return response.blob();
    }
    const response = await fetch(basePath, { headers });
    if (!response.ok) throw new Error(`FILE_DOWNLOAD_FAILED:${response.status}`);
    return response.blob();
  };

  const basePath = path || `/api/files/${encodeURIComponent(documentId)}`;
  const authorized = async (url) => {
    const token = await fetchAccessToken({ forceRefreshToken: false });
    if (!token) throw new Error('AUTH_REQUIRED');
    return await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  };
  const loadPage = async (number) => {
    const response = await authorized(`${basePath}/pages/${number}`);
    if (!response.ok) throw new Error(`FILE_PAGE_FAILED:${response.status}`);
    return await response.blob();
  };
  loadPageRef.current = loadPage;

  const showPreview = (nextPreview) => {
    const nextSplit = window.matchMedia(WORK_FILE_PREVIEW_SPLIT_MEDIA).matches;
    setSplitPreview(nextSplit);
    syncWorkFilePreviewSplitClass(previewIdRef.current, nextSplit);
    setPreview((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return nextPreview;
    });
  };

  /** Page pictures from the server; false = this document has none, use the browser's own preview. */
  const showPages = async () => {
    if (kind === 'image' || (kind === 'pdf' && readsPdf())) return false;
    const response = await authorized(`${basePath}/pages`);
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error(`FILE_PAGES_FAILED:${response.status}`);
      return false;
    }
    const { ratios } = await response.json();
    showPreview({ kind: 'pages', url: '', ratios });
    return true;
  };

  const runFileAction = async (action) => {
    if (busyAction) return;
    setBusyAction(action);
    try {
      if (action === 'preview' && await showPages()) return;
      const blob = await fetchFileBlob();
      // No page pictures and no PDF reader in the app: the phone's own viewer opens the file.
      if (action === 'preview' && kind === 'pdf' && isInApp()) {
        await sendBlobToApp(blob, fileName || 'cong-van.pdf', 'open');
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      if (action === 'preview') {
        let nextPreview = { kind, url: objectUrl };
        if (kind === 'spreadsheet') {
          nextPreview = {
            ...nextPreview,
            sheets: spreadsheetPreviewFromArrayBuffer(await blob.arrayBuffer()),
            sheetIndex: 0,
          };
        } else if (kind === 'docx') {
          nextPreview = { ...nextPreview, buffer: await blob.arrayBuffer() };
        }
        showPreview(nextPreview);
      } else {
        const anchor = window.document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileName || 'cong-van';
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      }
    } catch (error) {
      console.error('Document file action failed', error);
      window.alert(/:503$/.test(String(error?.message))
        ? 'File này đã cũ nên được chuyển sang ổ lưu trữ, hiện tạm chưa mở được. Vui lòng thử lại sau ít phút.'
        : 'Không thể mở tệp công văn. Vui lòng đăng nhập lại hoặc liên hệ quản trị viên.');
    } finally {
      setBusyAction('');
    }
  };

  const closePreview = () => {
    setPreview((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return null;
    });
  };

  return (
    <>
      {asButtons ? (
        <>
          {canPreview ? (
            <button type="button" className="is-preview" onClick={() => void runFileAction('preview')} disabled={Boolean(busyAction)}>
              {busyAction === 'preview' ? 'Đang mở…' : 'Xem trước'}
            </button>
          ) : null}
          <button type="button" onClick={() => void runFileAction('download')} disabled={Boolean(busyAction)}>
            {busyAction === 'download' ? 'Đang tải…' : 'Tải xuống'}
          </button>
        </>
      ) : (
        <span className={`${className} work-file-actions`.trim()}>
          <span className="work-file-name">{children}</span>
          {canPreview ? (
            <button
              type="button"
              className="work-file-icon-button"
              onClick={() => void runFileAction('preview')}
              disabled={Boolean(busyAction)}
              aria-label={`Xem trước ${fileName}`}
              title="Xem trước"
            >
              <EyeIcon />
            </button>
          ) : null}
          <button
            type="button"
            className="work-file-icon-button"
            onClick={() => void runFileAction('download')}
            disabled={Boolean(busyAction)}
            aria-label={`Tải xuống ${fileName}`}
            title="Tải xuống"
          >
            <DownloadIcon />
          </button>
          {busyAction ? <span className="work-file-busy" role="status">Đang tải…</span> : null}
        </span>
      )}
      {preview ? createPortal((
        <div className="work-file-preview-backdrop" role="presentation" onMouseDown={(event) => {
          if (splitPreview) return;
          if (event.target === event.currentTarget) closePreview();
        }}>
          <section
            className="work-file-preview-dialog"
            role="dialog"
            aria-modal={splitPreview ? 'false' : 'true'}
            aria-label={`Xem trước ${fileName}`}
          >
            <header>
              <strong>{fileName}</strong>
              <div>
                <button type="button" className="work-file-preview-action" onClick={() => void runFileAction('download')}>
                  <DownloadIcon />
                  <span>Tải xuống</span>
                </button>
                <button
                  ref={closeButtonRef}
                  type="button"
                  className="work-file-preview-close"
                  onClick={closePreview}
                  aria-label="Đóng xem trước"
                >
                  <CloseIcon />
                </button>
              </div>
            </header>
            <div className={`work-file-preview-content${preview.kind === 'docx' || preview.kind === 'spreadsheet' || preview.kind === 'pages' ? ' is-office' : ''}`}>
              {preview.kind === 'pages' ? <PagePreview ratios={preview.ratios} loadPage={loadPageStable} /> : null}
              {preview.kind === 'pdf' ? (
                <iframe src={preview.url} title={`Nội dung ${fileName}`} />
              ) : null}
              {preview.kind === 'image' ? (
                <img src={preview.url} alt={`Xem trước ${fileName}`} />
              ) : null}
              {preview.kind === 'docx' ? (
                <DocxPreviewBody buffer={preview.buffer} fileName={fileName} />
              ) : null}
              {preview.kind === 'spreadsheet' ? (
                <SpreadsheetPreviewBody
                  sheets={preview.sheets || []}
                  sheetIndex={preview.sheetIndex || 0}
                  onSheetChange={(sheetIndex) => setPreview((current) => (
                    current ? { ...current, sheetIndex } : current
                  ))}
                />
              ) : null}
            </div>
          </section>
        </div>
      ), window.document.body) : null}
    </>
  );
}

function DocxPreviewBody({ buffer, fileName }) {
  const containerRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!buffer || !containerRef.current) return undefined;
    let cancelled = false;
    const container = containerRef.current;
    container.replaceChildren();
    (async () => {
      try {
        const { renderAsync } = await import('docx-preview');
        if (cancelled) return;
        await renderAsync(buffer, container, undefined, {
          inWrapper: true,
          ignoreWidth: true,
          ignoreHeight: true,
          breakPages: true,
        });
      } catch (error) {
        console.error('DOCX preview failed', error);
        if (!cancelled) setError('Không xem trước được tệp Word này. Hãy tải xuống để mở bằng Microsoft Word.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [buffer]);

  return (
    <div className="work-office-preview">
      <p className="work-office-preview-note">
        Bản xem trước trên trình duyệt, có thể khác Microsoft Word. Tải xuống để xem bản gốc.
      </p>
      {error ? <p className="work-office-preview-error">{error}</p> : null}
      <div ref={containerRef} className="work-docx-preview" aria-label={`Nội dung ${fileName}`} />
    </div>
  );
}

function SpreadsheetPreviewBody({ sheets, sheetIndex, onSheetChange }) {
  const active = sheets[sheetIndex] || sheets[0];
  if (!active) {
    return <p className="work-office-preview-error">Không đọc được nội dung Excel.</p>;
  }
  const columnCount = active.rows.reduce((max, row) => Math.max(max, row.length), 0);
  return (
    <div className="work-office-preview">
      <p className="work-office-preview-note">
        Bản xem trước trên trình duyệt, có thể khác Microsoft Excel. Tải xuống để xem bản gốc.
        {active.truncated ? ' Chỉ hiện một phần trang tính để máy không bị chậm.' : ''}
      </p>
      {sheets.length > 1 ? (
        <div className="work-sheet-tabs" role="tablist" aria-label="Trang tính">
          {sheets.map((sheet, index) => (
            <button
              key={`${sheet.name}-${index}`}
              type="button"
              role="tab"
              aria-selected={index === sheetIndex}
              className={`work-sheet-tab${index === sheetIndex ? ' is-active' : ''}`}
              onClick={() => onSheetChange(index)}
            >
              {sheet.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="work-sheet-scroll">
        <table className="work-sheet-table">
          <tbody>
            {active.rows.length === 0 ? (
              <tr>
                <td>Trang tính trống.</td>
              </tr>
            ) : active.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {Array.from({ length: columnCount }, (_, columnIndex) => (
                  <td key={columnIndex}>{row[columnIndex] || ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

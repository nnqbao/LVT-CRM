import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useConvexAuth } from '@convex-dev/auth/react';
import { useMutation } from 'convex/react';
import { anyApi } from 'convex/server';
import BoardingModal from '../boarding/BoardingModal.jsx';
import { compressPhoto } from '../lib/compressPhoto.js';
import { messageFor } from '../lib/appErrorMessage';
import { settleRegisterUpload, uploadRegisterFile } from '../register/registerFiles.js';
import './tech.css';

const MESSAGE_MAX = 2000;
const PHOTO_MAX = 20 * 1024 * 1024;
const KINDS = [
  ['bug', 'Báo lỗi', 'Ví dụ: Bấm Lưu mà không thấy gì, màn hình bị che, không mở được file…'],
  ['idea', 'Góp ý', 'Ví dụ: Nên thêm nút…, chỗ này khó tìm, chữ quá nhỏ…'],
];

export function BugIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8.5 8.5a3.5 3.5 0 0 1 7 0" />
      <rect x="7" y="8.5" width="10" height="11" rx="5" />
      <path d="M12 11.5v8M3.5 13.5H7M17 13.5h3.5M4.5 7l3 2.6M19.5 7l-3 2.6M4.5 20l3-2.4M19.5 20l-3-2.4M9 5 7.8 3.4M15 5l1.2-1.6" />
    </svg>
  );
}

/** Con bọ ở góc trên bên phải: gửi báo lỗi / góp ý cho đội kỹ thuật (convex/techReports.ts). */
export default function TechReportButton({ pageTitle }) {
  const { fetchAccessToken } = useConvexAuth();
  const submit = useMutation(anyApi.techReports.submit);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('bug');
  const [message, setMessage] = useState('');
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!photo) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const close = () => {
    setOpen(false);
    setError('');
    if (sent) {
      setSent(false);
      setMessage('');
      setPhoto(null);
    }
  };

  const choosePhoto = async (chosen) => {
    if (!chosen) return;
    const file = await compressPhoto(chosen);
    if (!/\.(jpe?g|png|webp)$/i.test(file.name) || file.size > PHOTO_MAX) {
      setError('Ảnh phải là JPG hoặc PNG, tối đa 20 MB.');
      return;
    }
    setError('');
    setPhoto(file);
  };

  const send = async () => {
    if (!message.trim()) {
      setError('Thầy cô ghi giúp vài chữ về lỗi hoặc góp ý.');
      return;
    }
    setBusy(true);
    setError('');
    let uploaded = null;
    let committed = false;
    try {
      if (photo) uploaded = await uploadRegisterFile(fetchAccessToken, photo, 'tech-report');
      await submit({
        kind,
        message: message.trim(),
        path: window.location.pathname,
        pageTitle: String(pageTitle || ''),
        userAgent: navigator.userAgent,
        screen: `${window.innerWidth}×${window.innerHeight}, cỡ chữ ${document.documentElement.style.getPropertyValue('--lvt-text') || 1}`,
        ...(uploaded
          ? { cleanupToken: uploaded.cleanupToken, driveFileId: uploaded.driveFileId, driveChecksum: uploaded.driveChecksum, fileName: photo.name, fileSize: uploaded.fileSize || photo.size }
          : {}),
      });
      committed = true;
      setSent(true);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      if (uploaded) await settleRegisterUpload(fetchAccessToken, uploaded.cleanupToken, committed);
      setBusy(false);
    }
  };

  const active = KINDS.find(([id]) => id === kind);
  return (
    <>
      <button type="button" className="header-bug-button" onClick={() => setOpen(true)} aria-label="Báo lỗi, góp ý kỹ thuật" title="Báo lỗi, góp ý kỹ thuật" aria-haspopup="dialog">
        <BugIcon />
      </button>
      {open ? createPortal(
        <BoardingModal
          title={sent ? 'Đã gửi, cảm ơn thầy cô!' : 'Báo lỗi, góp ý kỹ thuật'}
          subtitle={sent ? 'Đội kỹ thuật đã nhận được và sẽ xem sớm.' : 'Gửi thẳng cho đội kỹ thuật, có kèm tên thầy cô để tiện hỏi lại.'}
          busy={busy}
          error={sent ? '' : error}
          onClose={close}
          onSubmit={sent ? undefined : send}
          submitLabel="Gửi"
        >
          {sent ? null : (
            <div className="tech-form">
              <div className="tech-kinds" role="group" aria-label="Loại">
                {KINDS.map(([id, label]) => (
                  <button key={id} type="button" className={kind === id ? 'is-active' : ''} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>
                ))}
              </div>
              <label>
                Nội dung
                <textarea rows={5} maxLength={MESSAGE_MAX} value={message} placeholder={active[2]} onChange={(event) => setMessage(event.target.value)} />
              </label>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png" hidden onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.target.value = ''; }} />
              {photo ? (
                <div className="tech-photo">
                  <img src={preview} alt="Ảnh sẽ gửi kèm" />
                  <button type="button" className="work-ghost-button" onClick={() => setPhoto(null)}>Bỏ ảnh</button>
                </div>
              ) : (
                <button type="button" className="work-outline-button" onClick={() => fileRef.current?.click()}>Thêm ảnh chụp màn hình</button>
              )}
              <small>Trang đang mở{pageTitle ? ` (${pageTitle})` : ''} và loại máy được gửi kèm tự động.</small>
            </div>
          )}
        </BoardingModal>,
        document.body,
      ) : null}
    </>
  );
}

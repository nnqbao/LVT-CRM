import React, { useEffect, useId } from 'react';
import '../work/work.css';

/** Popup for the Bán trú screens (shared work modal look; Esc / Đóng close it, not while busy). */
export default function BoardingModal({ title, subtitle = '', busy = false, onClose, onSubmit = undefined, submitLabel = '', wide = false, error = '', children = null }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  const body = (
    <>
      {children}
      {error ? <p className="bt-error" role="alert">{error}</p> : null}
      <div className="work-modal-actions">
        <button type="button" className="work-ghost-button" onClick={onClose} disabled={busy}>
          Đóng
        </button>
        {onSubmit ? (
          <button type="submit" className="work-primary-button" disabled={busy}>
            {busy ? 'Đang lưu…' : submitLabel}
          </button>
        ) : null}
      </div>
    </>
  );
  return (
    <div className="work-modal-backdrop bt-modal-backdrop" role="presentation" onClick={busy ? undefined : onClose}>
      <section
        className={`work-modal bt-modal${wide ? ' bt-modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id={titleId}>{title}</h3>
        {subtitle ? <p className="work-modal-context">{subtitle}</p> : null}
        {onSubmit ? (
          <form
            className="bt-modal-form"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit();
            }}
          >
            {body}
          </form>
        ) : (
          <div className="bt-modal-form">{body}</div>
        )}
      </section>
    </div>
  );
}

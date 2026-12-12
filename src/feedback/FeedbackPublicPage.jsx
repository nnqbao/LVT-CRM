import React, { useState } from 'react';
import { ConvexProvider, useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import { feedbackTokenFromPath } from './feedbackRoute.js';
import './feedback.css';

const TEXT_MAX = 2000;
const KEY_STORE = 'lvt-gop-y-key';
let memoryKey = '';

/** Random per-browser key for the daily limit only (never sent with anything that identifies a person). */
function browserKey() {
  try {
    const stored = window.localStorage.getItem(KEY_STORE);
    if (stored && /^[A-Za-z0-9_-]{16,64}$/.test(stored)) return stored;
  } catch {
    /* private mode: fall back to a per-tab key */
  }
  if (!memoryKey) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    memoryKey = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  try {
    window.localStorage.setItem(KEY_STORE, memoryKey);
  } catch {
    /* ignore */
  }
  return memoryKey;
}

const RATING_WORDS = ['', 'Rất không hài lòng', 'Chưa hài lòng', 'Bình thường', 'Hài lòng', 'Rất hài lòng'];

function FeedbackForm({ token }) {
  const info = useQuery(anyApi.feedback.publicInfo, { token });
  const submit = useMutation(anyApi.feedback.submit);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  if (info === undefined) return <p className="gy-muted">Đang tải…</p>;
  if (!info.ok) {
    return (
      <div className="gy-public-state">
        <h2>Link không còn hiệu lực</h2>
        <p>Link góp ý này không đúng hoặc đã được nhà trường thay bằng link mới. Vui lòng xin lại link từ nhà trường.</p>
      </div>
    );
  }
  if (info.paused) {
    return (
      <div className="gy-public-state">
        <h2>{info.label}</h2>
        <p>Nhà trường đang tạm dừng nhận góp ý. Vui lòng quay lại sau.</p>
      </div>
    );
  }
  if (sent) {
    return (
      <div className="gy-public-state gy-public-thanks">
        <h2>Cảm ơn {info.audience === 'parent' ? 'quý phụ huynh' : 'thầy cô'}!</h2>
        <p>Góp ý đã được gửi ẩn danh tới Ban giám hiệu. Nhà trường trân trọng mọi ý kiến để ngày càng hoàn thiện hơn.</p>
        <button type="button" className="gy-secondary" onClick={() => { setSent(false); setRating(0); setText(''); }}>Gửi góp ý khác</button>
      </div>
    );
  }

  const onSubmit = async (event) => {
    event.preventDefault();
    if (!rating) {
      setError('Vui lòng chọn số sao.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await submit({ token, rating, text, browserKey: browserKey() });
      setSent(true);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  };
  const shown = hover || rating;

  return (
    <form className="gy-public-form" onSubmit={onSubmit}>
      <h2>{info.label}</h2>
      <p className="gy-muted">
        Góp ý của {info.audience === 'parent' ? 'quý phụ huynh' : 'thầy cô'} giúp nhà trường cải tiến chất lượng ngày càng hoàn thiện hơn.
        Góp ý hoàn toàn <b>ẩn danh</b>: không cần đăng nhập, không ghi tên.
      </p>
      <fieldset className="gy-rate">
        <legend>Mức độ hài lòng của {info.audience === 'parent' ? 'quý phụ huynh' : 'thầy cô'}</legend>
        <div className="gy-rate-stars" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              className={n <= shown ? 'is-on' : ''}
              aria-label={`${n} sao: ${RATING_WORDS[n]}`}
              aria-pressed={rating === n}
              onMouseEnter={() => setHover(n)}
              onClick={() => setRating(n)}
            >
              ★
            </button>
          ))}
        </div>
        <p className="gy-rate-word" aria-live="polite">{shown ? RATING_WORDS[shown] : 'Chạm vào sao để chọn'}</p>
      </fieldset>
      <label className="gy-public-text">
        Ý kiến đóng góp (không bắt buộc)
        <textarea rows={7} maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="Điều nhà trường đang làm tốt, điều cần cải thiện, đề xuất cụ thể…" />
        <small>{text.length}/{TEXT_MAX} ký tự</small>
      </label>
      {error ? <p className="gy-error" role="alert">{error}</p> : null}
      <button type="submit" className="gy-primary gy-public-submit" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi góp ý'}</button>
    </form>
  );
}

/** Public, sign-in free page; uses a plain ConvexProvider so no session token is ever sent. */
export default function FeedbackPublicPage({ client }) {
  const token = feedbackTokenFromPath(window.location.pathname) || '';
  return (
    <main className="gy-public">
      <div className="gy-public-card">
        <header className="gy-public-head">
          <img src="/assets/logo-thcs-le-van-tam.png" alt="Logo Trường THCS Lê Văn Tám" width="56" height="56" />
          <div>
            <p className="gy-public-kicker">Trường THCS Lê Văn Tám</p>
            <h1>Góp ý cho nhà trường</h1>
          </div>
        </header>
        {client && token ? (
          <ConvexProvider client={client}>
            <FeedbackForm token={token} />
          </ConvexProvider>
        ) : (
          <div className="gy-public-state">
            <h2>Link không còn hiệu lực</h2>
            <p>Vui lòng xin lại link góp ý từ nhà trường.</p>
          </div>
        )}
      </div>
    </main>
  );
}

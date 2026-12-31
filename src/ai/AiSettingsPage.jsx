import React, { useEffect, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import '../register/register.css';

const FEATURE_LABELS = {
  register_summary: 'Tóm tắt Sổ văn bản',
};

const usd = (value, digits = 4) => `$${Number(value || 0).toFixed(digits)}`;
const when = (ms) =>
  new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Thiết lập AI (owner 2026-12-21): Super Admin only (convex/ai.ts). Model, monthly limit, this month's
 * spend and every AI call with its tokens and cost. The API key lives on the server (never shown).
 */
export default function AiSettingsPage() {
  const data = useQuery(anyApi.ai.settings, {});
  const save = useMutation(anyApi.ai.saveSettings);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  useEffect(() => {
    if (data && !form) setForm({ model: data.model, monthlyLimitUsd: String(data.monthlyLimitUsd) });
  }, [data, form]);

  if (data === undefined || !form) return <p className="rg-muted">Đang tải Thiết lập AI…</p>;
  const used = data.monthlyLimitUsd > 0 ? Math.min(100, (data.spentUsd / data.monthlyLimitUsd) * 100) : 100;
  const dirty = form.model !== data.model || Number(form.monthlyLimitUsd) !== data.monthlyLimitUsd;

  return (
    <div className="rg-page ai-page">
      <div className="rg-toolbar">
        <div>
          <h3>Thiết lập AI</h3>
          <p className="rg-muted">Chỉ Super Admin thấy mục này. AI đang dùng cho: tóm tắt văn bản trong Sổ văn bản và Hồ sơ công khai.</p>
        </div>
      </div>

      <section className="ai-cards">
        <div className="ai-card">
          <span>API</span>
          <strong className={data.hasKey ? 'is-ok' : 'is-bad'}>{data.hasKey ? 'Đã gắn key VSC' : 'Chưa gắn key'}</strong>
          <small>Key đặt trên máy chủ (không hiện, không lưu trong dữ liệu).</small>
        </div>
        <div className="ai-card">
          <span>Đã dùng tháng {data.month.slice(5)}/{data.month.slice(0, 4)}</span>
          <strong>{usd(data.spentUsd)} / {usd(data.monthlyLimitUsd, 2)}</strong>
          <div className="ai-meter" aria-hidden="true"><i style={{ width: `${used}%` }} className={used >= 100 ? 'is-full' : used >= 80 ? 'is-warn' : ''} /></div>
          <small>{data.callsThisMonth} lần gọi. Hết hạn mức thì AI tạm dừng tới tháng sau.</small>
        </div>
      </section>

      <form
        className="ai-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMessage({ type: '', text: '' });
          try {
            await save({ model: form.model, monthlyLimitUsd: Number(form.monthlyLimitUsd) });
            setMessage({ type: 'success', text: 'Đã lưu Thiết lập AI.' });
          } catch (err) {
            setMessage({ type: 'error', text: messageFor(err) });
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Mô hình AI
          <select value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
            {data.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — ${m.input}/${m.output} mỗi 1 triệu token (vào/ra){m.id === 'claude-haiku-5-5' ? ' · mặc định, rẻ nhất' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Hạn mức mỗi tháng (USD)
          <input type="number" min="0" max="1000" step="0.5" value={form.monthlyLimitUsd} onChange={(e) => setForm({ ...form, monthlyLimitUsd: e.target.value })} />
        </label>
        <button type="submit" className="rg-primary" disabled={busy || !dirty}>{busy ? 'Đang lưu…' : 'Lưu thiết lập'}</button>
      </form>
      {message.text ? <p className={message.type === 'error' ? 'rg-error' : 'rg-muted'} role="status">{message.text}</p> : null}

      <h4 className="ai-heading">Các lần gọi AI gần đây</h4>
      {data.calls.length === 0 ? (
        <div className="rg-empty">Chưa có lần gọi AI nào.</div>
      ) : (
        <div className="rg-table-wrap">
          <table className="rg-table">
            <thead>
              <tr><th>Thời điểm</th><th>Chức năng</th><th>Người dùng</th><th>Mô hình</th><th>Token vào</th><th>Token ra</th><th>Chi phí</th><th>Kết quả</th></tr>
            </thead>
            <tbody>
              {data.calls.map((call) => (
                <tr key={call._id}>
                  <td data-label="Thời điểm">{when(call.at)}</td>
                  <td data-label="Chức năng">{FEATURE_LABELS[call.feature] || call.feature}</td>
                  <td data-label="Người dùng">{call.userName || '—'}</td>
                  <td data-label="Mô hình">{call.model}</td>
                  <td data-label="Token vào">{call.inputTokens.toLocaleString('vi-VN')}</td>
                  <td data-label="Token ra">{call.outputTokens.toLocaleString('vi-VN')}</td>
                  <td data-label="Chi phí">{usd(call.costUsd, 5)}</td>
                  <td data-label="Kết quả">{call.ok ? 'Thành công' : `Lỗi${call.error ? ` (${call.error})` : ''}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

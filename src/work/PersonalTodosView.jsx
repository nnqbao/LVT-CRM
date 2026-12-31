import { Component, useId, useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import ConfirmActionModal from '../lib/ConfirmActionModal';
import { messageFor } from '../lib/appErrorMessage';
import { useNotificationFocus } from '../notifications/useNotificationFocus';
import {
  emptyTodoForm,
  formatTodoMoment,
  isTodoOverdue,
  TODO_NOTE_MAX,
  TODO_FOCUS_SOURCE_TYPES,
  TODO_TITLE_MAX,
  todoFormFromItem,
  validateTodoForm,
} from './personalTodoDisplay.js';

class TodoQueryBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="todo-state is-error" role="alert">
        <p>Không tải được danh sách việc. {messageFor(this.state.error)}</p>
        <button type="button" className="work-ghost-button" onClick={() => this.setState({ error: null })}>
          Thử lại
        </button>
      </div>
    );
  }
}

/** `schedule`: the same private item, worded as a calendar entry (Lịch công tác cá nhân), so its date is required. */
export function TodoForm({ initial, editingId = null, previousRemindAt = null, onDone, onCancel = null, schedule = false }) {
  const formId = useId();
  const create = useMutation(anyApi.personalTodos.create);
  const update = useMutation(anyApi.personalTodos.update);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState(/** @type {Record<string, string | undefined>} */ ({}));
  const [serverError, setServerError] = useState('');
  const [pending, setPending] = useState(false);

  const setField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (pending) return;
    const result = validateTodoForm(form, Date.now(), previousRemindAt, { requireDue: schedule });
    setErrors(result.errors);
    if (!result.ok) return;
    setPending(true);
    setServerError('');
    try {
      if (editingId) await update({ id: editingId, ...result.payload });
      else await create(result.payload);
      if (!editingId) setForm(emptyTodoForm());
      onDone?.(schedule ? (editingId ? 'Đã lưu lịch cá nhân.' : 'Đã tạo lịch cá nhân.') : editingId ? 'Đã lưu việc.' : 'Đã thêm việc.');
    } catch (error) {
      console.error('Personal todo save failed', error);
      setServerError(messageFor(error));
    } finally {
      setPending(false);
    }
  };

  const field = (name) => `${formId}-${name}`;
  return (
    <form className="todo-form" onSubmit={submit} noValidate aria-label={schedule ? 'Lịch công tác cá nhân' : editingId ? 'Sửa việc' : 'Thêm việc mới'}>
      {serverError ? <p className="work-feedback error" role="alert">{serverError}</p> : null}
      <div className="todo-field todo-field-wide">
        <label htmlFor={field('title')}>{schedule ? 'Tên công tác' : 'Tên việc'} <span aria-hidden="true">*</span></label>
        <input
          id={field('title')}
          type="text"
          required
          maxLength={TODO_TITLE_MAX}
          value={form.title}
          onChange={(event) => setField('title', event.target.value)}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? field('title-error') : undefined}
        />
        {errors.title ? <small id={field('title-error')} className="todo-field-error">{errors.title}</small> : null}
      </div>
      <div className="todo-field todo-field-wide">
        <label htmlFor={field('note')}>{schedule ? 'Địa điểm, ghi chú' : 'Ghi chú'}</label>
        <textarea
          id={field('note')}
          rows={2}
          maxLength={TODO_NOTE_MAX}
          value={form.note}
          onChange={(event) => setField('note', event.target.value)}
          aria-invalid={Boolean(errors.note)}
          aria-describedby={errors.note ? field('note-error') : undefined}
        />
        {errors.note ? <small id={field('note-error')} className="todo-field-error">{errors.note}</small> : null}
      </div>
      <div className="todo-field">
        <label htmlFor={field('due')}>{schedule ? <>Ngày giờ <span aria-hidden="true">*</span></> : 'Hạn chót'}</label>
        <input
          id={field('due')}
          type="datetime-local"
          step={60}
          value={form.due}
          onChange={(event) => setField('due', event.target.value)}
          aria-invalid={Boolean(errors.due)}
          aria-describedby={errors.due ? field('due-error') : undefined}
        />
        {errors.due ? <small id={field('due-error')} className="todo-field-error">{errors.due}</small> : null}
      </div>
      <div className="todo-field">
        <label htmlFor={field('remind')}>Nhắc lúc</label>
        <input
          id={field('remind')}
          type="datetime-local"
          step={60}
          value={form.remind}
          onChange={(event) => setField('remind', event.target.value)}
          aria-invalid={Boolean(errors.remind)}
          aria-describedby={errors.remind ? field('remind-error') : field('remind-help')}
        />
        {errors.remind ? (
          <small id={field('remind-error')} className="todo-field-error">{errors.remind}</small>
        ) : (
          <small id={field('remind-help')} className="todo-field-help">Gửi thông báo tới bạn vào giờ này.</small>
        )}
      </div>
      <ApproverField form={form} setField={setField} error={errors.approval} fieldId={field('approver')} />
      <div className="todo-form-actions">
        {onCancel ? (
          <button type="button" className="work-ghost-button" onClick={onCancel} disabled={pending}>
            Hủy
          </button>
        ) : null}
        <button type="submit" className="work-primary-button" disabled={pending}>
          {pending ? 'Đang lưu…' : editingId ? 'Lưu' : schedule ? 'Tạo lịch' : 'Thêm việc'}
        </button>
      </div>
    </form>
  );
}

const fold = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/**
 * Người duyệt (optional, owner 2026-12-21): search + list of who may approve for me (Ban giám hiệu, or
 * a higher level in my Tổ chuyên môn — personalTodos.approverOptions), and the two steps.
 */
function ApproverField({ form, setField, error, fieldId }) {
  const options = useQuery(anyApi.personalTodos.approverOptions, {});
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(Boolean(form.approverUserId));
  const selected = (options || []).find((row) => row._id === form.approverUserId);
  const list = useMemo(() => {
    const q = fold(search.trim());
    return (options || []).filter((row) => !q || fold(`${row.name} ${row.positionName} ${row.departmentName}`).includes(q));
  }, [options, search]);

  return (
    <fieldset className="todo-field todo-field-wide todo-approver">
      <legend>
        <button type="button" className="todo-approver-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          <span className="todo-chevron" aria-hidden="true">›</span> Người duyệt <small>(không bắt buộc)</small>
        </button>
      </legend>
      {open ? (
        <>
          {selected ? (
            <p className="todo-approver-chosen">
              <strong>{selected.name}</strong>
              <span>{[selected.positionName, selected.departmentName].filter(Boolean).join(' · ')}</span>
              <button type="button" className="work-ghost-button" onClick={() => setField('approverUserId', '')}>Bỏ chọn</button>
            </p>
          ) : null}
          {options === undefined ? (
            <p className="todo-field-help">Đang tải danh sách…</p>
          ) : options.length === 0 ? (
            <p className="todo-field-help">Không có người duyệt phù hợp (cấp cao hơn trong tổ chuyên môn hoặc Ban Giám hiệu).</p>
          ) : (
            <>
              <input
                id={fieldId}
                type="search"
                className="todo-approver-search"
                placeholder="Tìm theo tên, chức vụ, tổ…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Tìm người duyệt"
              />
              <ul className="todo-approver-list" role="radiogroup" aria-label="Chọn người duyệt">
                {list.map((row) => (
                  <li key={row._id}>
                    <label className={form.approverUserId === row._id ? 'is-selected' : ''}>
                      <input
                        type="radio"
                        name={`${fieldId}-approver`}
                        checked={form.approverUserId === row._id}
                        onChange={() => setField('approverUserId', row._id)}
                      />
                      <span>{row.name}</span>
                      <small>{[row.positionName, row.departmentName].filter(Boolean).join(' · ')}</small>
                    </label>
                  </li>
                ))}
                {!list.length ? <li className="todo-field-help">Không tìm thấy.</li> : null}
              </ul>
            </>
          )}
          {form.approverUserId ? (
            <div className="todo-approver-steps">
              <label>
                <input type="checkbox" checked={Boolean(form.approveBefore)} onChange={(event) => setField('approveBefore', event.target.checked)} />
                Duyệt trước khi làm
              </label>
              <label>
                <input type="checkbox" checked={Boolean(form.approveAfter)} onChange={(event) => setField('approveAfter', event.target.checked)} />
                Duyệt khi hoàn thành
              </label>
            </div>
          ) : null}
          {error ? <small className="todo-field-error">{error}</small> : null}
        </>
      ) : null}
    </fieldset>
  );
}

const PLAN_LABEL = { pending: 'Chờ duyệt trước khi làm', approved: 'Đã duyệt kế hoạch', returned: 'Kế hoạch bị trả lại' };
const DONE_LABEL = { pending: 'Chờ duyệt hoàn thành', approved: 'Đã duyệt hoàn thành', returned: 'Hoàn thành bị trả lại' };

function TodoItem({ todo, editing, onEdit, onCancelEdit, onSaved, onToggle, onDelete, busy }) {
  if (editing) {
    return (
      <li className="todo-item is-editing" data-focus-id={todo._id}>
        <TodoForm
          initial={todoFormFromItem(todo)}
          editingId={todo._id}
          previousRemindAt={todo.remindAt}
          onDone={onSaved}
          onCancel={onCancelEdit}
        />
      </li>
    );
  }
  const done = Boolean(todo.completedAt);
  const overdue = isTodoOverdue(todo);
  const waitingDone = todo.doneStatus === 'pending';
  const planBlocked = Boolean(todo.approverUserId && todo.approveBefore && todo.planStatus !== 'approved');
  return (
    <li className={`todo-item${done ? ' is-done' : ''}`} data-focus-id={todo._id}>
      <div className="todo-check">
        {/* Owner 2026-12-21: a confirmed "Đã hoàn thành" button instead of a checkbox, so a completion is
            sent once (no repeated pings to the approver). Clock = chờ duyệt hoàn thành, green tick = done. */}
        {done ? (
          <span className="todo-state-icon is-done" role="img" aria-label="Đã hoàn thành" title="Đã hoàn thành">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </span>
        ) : waitingDone ? (
          <span className="todo-state-icon is-waiting" role="img" aria-label="Chờ duyệt hoàn thành" title="Chờ duyệt hoàn thành">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
          </span>
        ) : null}
        <strong className="todo-title">{todo.title}</strong>
      </div>
      {todo.note ? <p className="todo-note">{todo.note}</p> : null}
      {todo.approverUserId ? (
        <p className="todo-approval">
          <span>Người duyệt: <strong>{todo.approverName || '—'}</strong></span>
          {todo.approveBefore && todo.planStatus ? <span className={`todo-pill is-${todo.planStatus}`}>{PLAN_LABEL[todo.planStatus]}</span> : null}
          {todo.approveAfter && todo.doneStatus ? <span className={`todo-pill is-${todo.doneStatus}`}>{DONE_LABEL[todo.doneStatus]}</span> : null}
          {todo.planStatus === 'returned' && todo.planReason ? <span className="todo-reason">Lý do: {todo.planReason}</span> : null}
          {todo.doneStatus === 'returned' && todo.doneReason ? <span className="todo-reason">Lý do: {todo.doneReason}</span> : null}
        </p>
      ) : null}
      <p className="todo-meta">
        {done ? <span className="todo-pill is-done">Hoàn thành</span> : overdue ? <span className="todo-pill is-overdue">Quá hạn</span> : null}
        {todo.dueAt ? <span>Hạn chót {formatTodoMoment(todo.dueAt)}</span> : <span>Không có hạn chót</span>}
        {todo.remindAt ? <span>Nhắc lúc {formatTodoMoment(todo.remindAt)}</span> : null}
        {done ? <span>Xong lúc {formatTodoMoment(todo.completedAt)}</span> : null}
      </p>
      <div className="todo-actions">
        {!done && !waitingDone ? (
          <button
            type="button"
            className="work-primary-button todo-complete"
            onClick={() => onToggle(todo, true)}
            disabled={busy || planBlocked}
            title={planBlocked ? 'Chờ người duyệt đồng ý trước khi làm' : undefined}
          >
            Đã hoàn thành
          </button>
        ) : null}
        {!done && !waitingDone ? (
          <button type="button" className="work-ghost-button" onClick={() => onEdit(todo)} disabled={busy}>
            Sửa
          </button>
        ) : null}
        <button type="button" className="work-ghost-button todo-delete" onClick={() => onDelete(todo)} disabled={busy}>
          Xóa
        </button>
      </div>
    </li>
  );
}

function TodoList({ focusTarget, showApprovals = true }) {
  const data = useQuery(anyApi.personalTodos.listMine, {});
  const setCompleted = useMutation(anyApi.personalTodos.setCompleted);
  const remove = useMutation(anyApi.personalTodos.remove);
  const [editingId, setEditingId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmDone, setConfirmDone] = useState(null);

  useNotificationFocus(focusTarget, { acceptSourceTypes: TODO_FOCUS_SOURCE_TYPES });

  const run = async (id, operation, success) => {
    setBusyId(id);
    setFeedback({ type: '', text: '' });
    try {
      await operation();
      if (success) setFeedback({ type: 'success', text: success });
      return true;
    } catch (error) {
      console.error('Personal todo action failed', error);
      setFeedback({ type: 'error', text: messageFor(error) });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const itemProps = (todo) => ({
    todo,
    editing: editingId === String(todo._id),
    busy: busyId === String(todo._id),
    onEdit: (item) => setEditingId(String(item._id)),
    onCancelEdit: () => setEditingId(null),
    onSaved: (text) => {
      setEditingId(null);
      setFeedback({ type: 'success', text });
    },
    // "Đã hoàn thành" always asks first; the server ignores a repeat while it waits for the approver.
    onToggle: (item) => setConfirmDone(item),
    onDelete: (item) => setConfirmDelete(item),
  });

  return (
    <>
      {showApprovals ? <ToApproveList /> : null}
      <section className="todo-card" aria-labelledby="todo-add-heading">
        <h3 id="todo-add-heading">Thêm việc</h3>
        <TodoForm initial={emptyTodoForm()} onDone={(text) => setFeedback({ type: 'success', text })} />
      </section>

      {feedback.text ? (
        <div className={`work-feedback ${feedback.type}`} role="status" aria-live="polite">
          {feedback.text}
        </div>
      ) : null}

      {data === undefined ? (
        <p className="todo-state">Đang tải danh sách việc…</p>
      ) : (
        <>
          <section className="todo-card" aria-labelledby="todo-open-heading">
            <h3 id="todo-open-heading">
              Cần làm <span className="todo-count">{data.open.length}</span>
            </h3>
            {data.open.length ? (
              <ul className="todo-list">
                {data.open.map((todo) => <TodoItem key={todo._id} {...itemProps(todo)} />)}
              </ul>
            ) : (
              <p className="todo-state">Chưa có việc cần làm. Thêm việc ở biểu mẫu phía trên.</p>
            )}
          </section>
          {data.completed.length ? (
            <section className="todo-card" aria-labelledby="todo-done-heading">
              <h3 id="todo-done-heading">
                Đã hoàn thành gần đây <span className="todo-count">{data.completed.length}</span>
              </h3>
              <ul className="todo-list">
                {data.completed.map((todo) => <TodoItem key={todo._id} {...itemProps(todo)} />)}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {confirmDone ? (
        <ConfirmActionModal
          title={`Bạn có chắc chắn xác nhận hoàn thành “${confirmDone.title}”?`}
          description={
            confirmDone.approverUserId && confirmDone.approveAfter
              ? `Việc sẽ được gửi ${confirmDone.approverName || 'người duyệt'} duyệt hoàn thành và không bấm lại được.`
              : 'Việc chuyển sang Đã hoàn thành.'
          }
          confirmLabel="Xác nhận hoàn thành"
          tone="primary"
          pending={busyId === String(confirmDone._id)}
          onCancel={() => setConfirmDone(null)}
          onConfirm={async () => {
            const target = confirmDone;
            const ok = await run(
              String(target._id),
              () => setCompleted({ id: target._id, done: true }),
              target.approverUserId && target.approveAfter ? 'Đã gửi duyệt hoàn thành.' : 'Đã hoàn thành.',
            );
            if (ok) setConfirmDone(null);
          }}
        />
      ) : null}
      {confirmDelete ? (
        <ConfirmActionModal
          title={`Xóa việc “${confirmDelete.title}”? Việc sẽ biến mất khỏi danh sách và không còn nhắc.`}
          confirmLabel="Xóa"
          pending={busyId === String(confirmDelete._id)}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => {
            const target = confirmDelete;
            const ok = await run(String(target._id), () => remove({ id: target._id }), 'Đã xóa việc.');
            if (ok) {
              setConfirmDelete(null);
              if (editingId === String(target._id)) setEditingId(null);
            }
          }}
        />
      ) : null}
    </>
  );
}

/** Việc riêng của đồng nghiệp chọn tôi làm người duyệt (only those). */
export function ToApproveList({ title = 'Việc chờ tôi duyệt', help = 'Việc riêng của đồng nghiệp đã chọn bạn làm người duyệt.' }) {
  const rows = useQuery(anyApi.personalTodos.listToApprove, {});
  const decide = useMutation(anyApi.personalTodos.decide);
  const [returning, setReturning] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });
  if (!rows || rows.length === 0) return null;
  const pendingCount = rows.filter((row) => row.pending).length;
  const act = async (row, approve) => {
    setBusy(String(row._id));
    setMessage({ type: '', text: '' });
    try {
      await decide({ id: row._id, step: row.pending, approve, ...(approve ? {} : { reason }) });
      setReturning(null);
      setReason('');
      setMessage({ type: 'success', text: approve ? 'Đã duyệt.' : 'Đã trả lại.' });
    } catch (error) {
      setMessage({ type: 'error', text: messageFor(error) });
    } finally {
      setBusy('');
    }
  };
  return (
    <section className="todo-card todo-to-approve" aria-labelledby="todo-approve-heading">
      <h3 id="todo-approve-heading">
        {title} <span className="todo-count">{pendingCount}</span>
      </h3>
      <p className="todo-field-help">{help}</p>
      {message.text ? <div className={`work-feedback ${message.type}`} role="status">{message.text}</div> : null}
      <ul className="todo-list">
        {rows.map((row) => (
          <li key={row._id} className={`todo-item${row.pending ? '' : ' is-done'}`}>
            <p className="todo-approval">
              <strong>{row.ownerName}</strong>
              <span className={`todo-pill is-${row.pending ? 'pending' : row.planStatus === 'returned' || row.doneStatus === 'returned' ? 'returned' : 'approved'}`}>
                {row.pending === 'plan' ? 'Duyệt trước khi làm' : row.pending === 'done' ? 'Duyệt hoàn thành' : row.doneStatus === 'approved' ? 'Đã duyệt hoàn thành' : row.planStatus === 'approved' ? 'Đã duyệt kế hoạch' : 'Đã trả lại'}
              </span>
            </p>
            <strong className="todo-title">{row.title}</strong>
            {row.note ? <p className="todo-note">{row.note}</p> : null}
            <p className="todo-meta">{row.dueAt ? <span>Hạn chót {formatTodoMoment(row.dueAt)}</span> : <span>Không có hạn chót</span>}</p>
            {row.pending ? (
              returning === String(row._id) ? (
                <div className="todo-return">
                  <textarea rows={2} maxLength={500} placeholder="Lý do trả lại (bắt buộc)" value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Lý do trả lại" />
                  <div className="todo-actions">
                    <button type="button" className="work-ghost-button" onClick={() => { setReturning(null); setReason(''); }} disabled={Boolean(busy)}>Hủy</button>
                    <button type="button" className="work-primary-button" onClick={() => act(row, false)} disabled={Boolean(busy) || !reason.trim()}>Gửi trả lại</button>
                  </div>
                </div>
              ) : (
                <div className="todo-actions">
                  <button type="button" className="work-ghost-button" onClick={() => { setReturning(String(row._id)); setReason(''); }} disabled={Boolean(busy)}>Trả lại</button>
                  <button type="button" className="work-primary-button" onClick={() => act(row, true)} disabled={Boolean(busy)}>Duyệt</button>
                </div>
              )
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Việc của tôi": private to-dos, visible only to their owner (and the approver they choose). */
export default function PersonalTodosView({ focusTarget = null, title = 'Việc của tôi', intro = 'Danh sách việc riêng của bạn. Chỉ bạn nhìn thấy (và người duyệt nếu bạn chọn); không liên quan đến công văn.', hideHead = false, showApprovals = true }) {
  return (
    <section className="work-user-view personal-todos-view">
      {hideHead ? (
        <p className="todo-intro">{intro}</p>
      ) : (
        <header className="todo-head">
          <h2>{title}</h2>
          <p>{intro}</p>
        </header>
      )}
      <TodoQueryBoundary>
        <TodoList focusTarget={focusTarget} showApprovals={showApprovals} />
      </TodoQueryBoundary>
    </section>
  );
}

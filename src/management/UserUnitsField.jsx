import React from 'react';
import './userUnits.css';

export const UNIT_ROLES = [
  ['member', 'Thành viên'],
  ['deputy', 'Phó phòng'],
  ['head', 'Trưởng phòng'],
];
const ROLE_LABEL = Object.fromEntries(UNIT_ROLES);

/** [{ unitId, role }] of one account from users.bootstrap `units`. */
export function userUnitsOf(units, userId) {
  const id = String(userId);
  return (units || [])
    .filter((unit) => unit.memberUserIds.includes(id))
    .map((unit) => ({ unitId: unit._id, role: unit.headUserId === id ? 'head' : unit.deputyUserIds.includes(id) ? 'deputy' : 'member' }));
}

/** "Đảng ủy (Trưởng phòng), Nhóm IT" for the user list. */
export function userUnitsLabel(units, userId) {
  return userUnitsOf(units, userId)
    .map(({ unitId, role }) => `${units.find((unit) => unit._id === unitId)?.name || ''}${role === 'member' ? '' : ` (${ROLE_LABEL[role]})`}`)
    .join(', ');
}

/**
 * Phòng ban of an account (Thiết lập người dùng): one row per Phòng ban, each with its own chức vụ, and
 * "+ Thêm phòng ban" for the next one. Saved with the account; a row without a Phòng ban is not sent.
 */
export default function UserUnitsField({ units, value, onChange, users, userId = '' }) {
  const taken = new Set(value.map((row) => row.unitId).filter(Boolean));
  const nameOf = (id) => users.find((user) => String(user._id) === String(id))?.name || 'người khác';
  const patch = (index, change) => onChange(value.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const waiting = value.some((row) => !row.unitId);
  return (
    <fieldset className="user-units-field">
      <legend>Phòng ban và chức vụ phòng ban</legend>
      {value.length ? (
        <ul>
          {value.map((row, index) => {
            const unit = units.find((item) => item._id === row.unitId);
            const otherHead = row.role === 'head' && unit?.headUserId && unit.headUserId !== String(userId) ? nameOf(unit.headUserId) : '';
            return (
              <li key={row.unitId || 'new'}>
                <select aria-label={`Phòng ban ${index + 1}`} value={row.unitId} onChange={(event) => patch(index, { unitId: event.target.value })}>
                  <option value="">Chọn phòng ban…</option>
                  {units.filter((item) => item._id === row.unitId || !taken.has(item._id)).map((item) => (
                    <option key={item._id} value={item._id}>{item.name}</option>
                  ))}
                </select>
                <select aria-label={`Chức vụ ở ${unit?.name || `phòng ban ${index + 1}`}`} value={row.role} onChange={(event) => patch(index, { role: event.target.value })}>
                  {UNIT_ROLES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                <button type="button" className="user-units-remove" aria-label={`Bỏ ${unit?.name || 'dòng này'}`} onClick={() => onChange(value.filter((_, i) => i !== index))}>
                  ×
                </button>
                {otherHead ? <small>Trưởng phòng hiện tại là {otherHead}. Lưu lại sẽ thay bằng người này.</small> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>Chưa thuộc phòng ban nào.</p>
      )}
      <button
        type="button"
        className="user-units-add"
        disabled={waiting || taken.size >= units.length}
        onClick={() => onChange([...value, { unitId: '', role: 'member' }])}
      >
        + Thêm phòng ban
      </button>
    </fieldset>
  );
}

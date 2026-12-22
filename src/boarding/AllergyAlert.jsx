import React from 'react';

/**
 * Lưu ý dị ứng must be the most visible thing on every Bán trú screen (owner 2026-12-11: a child
 * eating what they are allergic to is the worst case). Red badge with an icon on each student, and
 * a red banner listing every child with a note at the top of a class / the day list.
 */
export function AllergyBadge({ note }) {
  if (!note) return null;
  return (
    <span className="bt-allergy" title={`Lưu ý dị ứng: ${note}`}>
      <span aria-hidden="true">⚠</span>
      <span className="sr-only">Lưu ý dị ứng: </span>
      {note}
    </span>
  );
}

/**
 * Góp ý tập huấn 2026-12-21: the list can fold away to keep the screen short, but the red header with
 * the count stays visible when folded, and every student row keeps its own red badge.
 */
export function AllergyBanner({ items, context = '' }) {
  const list = (items || []).filter((item) => item.allergyNote);
  if (!list.length) return null;
  return (
    <details className="bt-allergy-banner" role="alert" aria-label="Lưu ý dị ứng">
      <summary>
        <span className="bt-allergy-chevron" aria-hidden="true">›</span>
        <h4>
          <span aria-hidden="true">⚠</span> LƯU Ý DỊ ỨNG — {list.length} học sinh{context ? ` ${context}` : ''}
        </h4>
        <small className="bt-allergy-toggle-hint">Bấm để xem / thu gọn</small>
      </summary>
      <ul>
        {list.map((item, i) => (
          <li key={`${item.fullName}-${i}`}>
            <strong>{item.fullName}</strong>
            {item.mainClass ? <small> ({item.mainClass}{item.className ? ` · ${item.className}` : ''})</small> : null}
            : <span className="bt-allergy-text">{item.allergyNote}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

import React from 'react';

/** NAM / NỮ of a lớp bán trú (owner 2026-12-22): must be readable at a glance, so word + colour. */
export default function BoardingGenderBadge({ gender, large = false }) {
  const known = gender === 'nam' || gender === 'nu';
  return (
    <b className={`bt-gender is-${known ? gender : 'none'}${large ? ' is-large' : ''}`}>
      {gender === 'nam' ? 'NAM' : gender === 'nu' ? 'NỮ' : 'CHƯA CHỌN NAM / NỮ'}
    </b>
  );
}

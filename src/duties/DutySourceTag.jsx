import { DUTY_SOURCES, dutySourceLabel, dutySourceOf } from './dutySource.js';
import './dutySource.css';

export function DutySourceChip({ item }) {
  const kind = dutySourceOf(item);
  return <span className={`duty-source-chip src-${kind}`}>{dutySourceLabel(kind)}</span>;
}

export function DutySourceLegend({ kinds = DUTY_SOURCES.map(([kind]) => kind) }) {
  return (
    <ul className="duty-source-legend" aria-label="Màu theo người tạo lịch">
      {DUTY_SOURCES.filter(([kind]) => kinds.includes(kind)).map(([kind, label]) => (
        <li key={kind} className={`src-${kind}`}>{label}</li>
      ))}
    </ul>
  );
}

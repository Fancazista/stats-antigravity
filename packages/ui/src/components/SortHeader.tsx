import { SortIcon } from './Icons';

export function SortHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: 'asc' | 'desc';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`th-sort-btn ${active ? 'is-active' : ''}`}
      onClick={onClick}
    >
      <span>{label}</span>
      {active && <SortIcon dir={dir} />}
    </button>
  );
}

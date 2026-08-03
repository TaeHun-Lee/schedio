import { Bell, Plus, Search } from "lucide-react";

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onCreateSchedule: () => void;
  attentionCount?: number;
  onAttentionClick?: () => void;
}

export function Header({
  searchQuery,
  onSearchChange,
  onCreateSchedule,
  attentionCount = 0,
  onAttentionClick,
}: HeaderProps) {
  return (
    <header className="app-header">
      <div className="brand" role="img" aria-label="Schedio 홈">
        <span className="brand-mark" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="brand-name">Schedio</span>
      </div>

      <label className="global-search">
        <Search size={20} aria-hidden="true" />
        <span className="sr-only">자동화 검색</span>
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="검색 (자동화, 담당자...)"
        />
      </label>

      <div className="header-actions">
        <button
          className="icon-button notification-button"
          type="button"
          onClick={onAttentionClick}
          aria-label={`확인이 필요한 작업 ${attentionCount}건`}
        >
          <Bell size={22} aria-hidden="true" />
          {attentionCount ? <span className="notification-dot" aria-hidden="true" /> : null}
        </button>

        <button
          className="primary-button create-button"
          type="button"
          onClick={onCreateSchedule}
          aria-label="새 자동화"
          data-testid="open-create-automation"
        >
          <Plus size={19} aria-hidden="true" />
          <span>새 자동화</span>
        </button>
      </div>
    </header>
  );
}

import { Bell, ChevronDown, Plus, Search } from "lucide-react";

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onCreateSchedule: () => void;
  viewerName?: string;
  attentionCount?: number;
}

export function Header({
  searchQuery,
  onSearchChange,
  onCreateSchedule,
  viewerName = "Schedio User",
  attentionCount = 0,
}: HeaderProps) {
  const initials = viewerName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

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
          aria-label={`확인이 필요한 작업 ${attentionCount}건`}
        >
          <Bell size={22} aria-hidden="true" />
          {attentionCount ? <span className="notification-dot" aria-hidden="true" /> : null}
        </button>

        <button className="profile-button" type="button" aria-label={`${viewerName} 사용자 메뉴`}>
          <span className="avatar" aria-hidden="true">{initials || "SU"}</span>
          <span className="profile-name">{viewerName}</span>
          <ChevronDown size={18} aria-hidden="true" />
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

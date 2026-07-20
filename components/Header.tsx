import { Bell, ChevronDown, Plus, Search } from "lucide-react";

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onCreateSchedule: () => void;
}

export function Header({
  searchQuery,
  onSearchChange,
  onCreateSchedule,
}: HeaderProps) {
  return (
    <header className="app-header">
      <div className="brand" aria-label="Schedio 홈">
        <span className="brand-mark" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="brand-name">Schedio</span>
      </div>

      <label className="global-search">
        <Search size={20} aria-hidden="true" />
        <span className="sr-only">일정 검색</span>
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="검색 (일정, 결과, 에이전트...)"
        />
      </label>

      <div className="header-actions">
        <button className="icon-button notification-button" type="button" aria-label="알림 보기">
          <Bell size={22} aria-hidden="true" />
          <span className="notification-dot" aria-hidden="true" />
        </button>

        <button className="profile-button" type="button" aria-label="Alex Kim 사용자 메뉴">
          <span className="avatar" aria-hidden="true">AK</span>
          <span className="profile-name">Alex Kim</span>
          <ChevronDown size={18} aria-hidden="true" />
        </button>

        <button className="primary-button create-button" type="button" onClick={onCreateSchedule}>
          <Plus size={19} aria-hidden="true" />
          <span>새 일정 만들기</span>
        </button>
      </div>
    </header>
  );
}

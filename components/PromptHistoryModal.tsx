"use client";
import { X, RotateCcw } from "lucide-react";
import type { PromptVersion } from "@/types/automation";

interface PromptHistoryModalProps {
  versions: PromptVersion[];
  currentVersion: PromptVersion;
  onClose: () => void;
  onRestore: (version: number) => void;
}

export function PromptHistoryModal({ versions, currentVersion, onClose, onRestore }: PromptHistoryModalProps) {
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="prompt-history-title">
      <div className="modal-content">
        <header className="modal-header">
          <h2 id="prompt-history-title" className="modal-title">
            프롬프트 버전 히스토리
          </h2>
          <button type="button" className="close-button" onClick={onClose} aria-label="닫기">
            <X size={20} />
          </button>
        </header>

        <div className="modal-body">
          {versions.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state-text">복원할 이전 프롬프트 버전이 없습니다.</p>
            </div>
          ) : (
            <ul className="version-list">
              {versions.map((version) => (
                <li
                  key={version.id}
                  className={`version-item ${version.version === currentVersion.version ? "active" : ""}`}
                >
                  <div className="version-meta">
                    <span className="version-badge">v{version.version}</span>
                    <time className="version-date" dateTime={version.createdAt}>
                      {new Date(version.createdAt).toLocaleString()}
                    </time>
                    {version.changeReason && (
                      <span className="version-reason">{version.changeReason}</span>
                    )}
                  </div>
                  <div className="version-actions">
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => onRestore(version.version)}
                      disabled={version.version === currentVersion.version}
                    >
                      <RotateCcw size={14} className="button-icon" />
                      이 버전으로 복원
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="modal-footer">
          <button type="button" className="secondary-button" onClick={onClose}>
            닫기
          </button>
        </footer>
      </div>
    </div>
  );
}

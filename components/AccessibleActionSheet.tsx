"use client";

import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

const focusableSelector = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

interface AccessibleActionSheetProps {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  testId?: string;
  returnFocusElement?: HTMLElement | null;
}

/**
 * One modal contract for a centered desktop dialog and a mobile action sheet.
 * It is intentionally UI-only: closing never implies approval or mutation.
 */
export function AccessibleActionSheet({
  title,
  description,
  onClose,
  children,
  footer,
  className,
  testId,
  returnFocusElement,
}: AccessibleActionSheetProps) {
  const generatedId = useId().replaceAll(":", "");
  const titleId = `action-sheet-title-${generatedId}`;
  const descriptionId = `action-sheet-description-${generatedId}`;
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const returnFocusRef = useRef(returnFocusElement);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousFocus = returnFocusRef.current ?? (document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null);
    const backdrop = backdropRef.current;
    const dialog = dialogRef.current;
    const bodyOverflow = document.body.style.overflow;
    const background = [...document.body.children]
      .filter((node): node is HTMLElement => node instanceof HTMLElement && node !== backdrop)
      .map((node) => ({
        node,
        inert: node.inert,
        ariaHidden: node.getAttribute("aria-hidden"),
      }));

    dialog?.querySelector<HTMLElement>("[data-action-sheet-initial]")?.focus();
    document.body.style.overflow = "hidden";
    for (const item of background) {
      item.node.inert = true;
      item.node.setAttribute("aria-hidden", "true");
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(focusableSelector)]
        .filter((item) => !item.hidden && item.getAttribute("aria-hidden") !== "true");
      if (!items.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = bodyOverflow;
      for (const item of background) {
        item.node.inert = item.inert;
        if (item.ariaHidden === null) item.node.removeAttribute("aria-hidden");
        else item.node.setAttribute("aria-hidden", item.ariaHidden);
      }
      previousFocus?.focus();
    };
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="action-sheet-backdrop"
      ref={backdropRef}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={["action-sheet-card", className].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        data-testid={testId}
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="action-sheet-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            aria-label={`${title} 닫기`}
            data-action-sheet-initial
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="action-sheet-body" data-testid={testId ? `${testId}-body` : undefined}>
          {children}
        </div>
        {footer ? <footer className="action-sheet-footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

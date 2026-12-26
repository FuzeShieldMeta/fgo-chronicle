"use client";

import {
  useEffect,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";

const SLASH_IGNORE_SELECTOR =
  "input, select, textarea, [contenteditable], [role='dialog'], [role='listbox'], dialog[open]";
const OPEN_DIALOG_SELECTOR = "dialog[open], [role='dialog']";

function isMatchingTarget(
  target: EventTarget | null,
  selector: string,
): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest(selector));
}

export function isSlashShortcutBlocked(
  target: EventTarget | null,
  extraSelector?: string,
): boolean {
  const selector = extraSelector
    ? `${SLASH_IGNORE_SELECTOR}, ${extraSelector}`
    : SLASH_IGNORE_SELECTOR;
  return (
    isMatchingTarget(target, selector) ||
    Boolean(document.querySelector(OPEN_DIALOG_SELECTOR))
  );
}

export function isCommandKShortcut(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "k"
  );
}

export function isCommandKBlocked(target: EventTarget | null): boolean {
  return (
    isMatchingTarget(target, OPEN_DIALOG_SELECTOR) ||
    Boolean(document.querySelector(OPEN_DIALOG_SELECTOR))
  );
}

export function focusAndSelectInput(input: HTMLInputElement | null) {
  if (!input) return;
  input.focus({ preventScroll: true });
  if (input.value) input.select();
}

export function handleSearchInputEscape(
  event: ReactKeyboardEvent<HTMLInputElement>,
  value: string,
  onClear: () => void,
) {
  if (event.key !== "Escape" || value.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  onClear();
}

export function useSearchShortcut(
  inputRef: RefObject<HTMLInputElement | null>,
) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (isCommandKShortcut(event)) {
        if (isCommandKBlocked(event.target)) return;
        event.preventDefault();
        focusAndSelectInput(inputRef.current);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "/") return;
      if (isSlashShortcutBlocked(event.target)) return;
      event.preventDefault();
      focusAndSelectInput(inputRef.current);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inputRef]);
}

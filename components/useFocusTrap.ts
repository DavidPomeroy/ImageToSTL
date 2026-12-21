"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps keyboard focus inside `containerRef` while `active` is true: moves
 * focus in on open (to `focusOnOpen` or the container itself), wraps Tab /
 * Shift+Tab at the ends (and pulls focus back if it escaped), reports Escape
 * through `onEscape`, and restores focus to the previously focused element on
 * close. Shared by Modal and the mobile settings sheet.
 *
 * Callbacks are read through refs so inline arrows do not re-run the effect
 * (which would re-trap and steal focus on every render).
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: {
    onEscape?: () => void;
    /** Element to focus on open; defaults to the container. */
    focusOnOpen?: () => HTMLElement | null | undefined;
  } = {}
): void {
  const onEscapeRef = useRef(options.onEscape);
  onEscapeRef.current = options.onEscape;
  const focusOnOpenRef = useRef(options.focusOnOpen);
  focusOnOpenRef.current = options.focusOnOpen;

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    // Filter out display:none controls (e.g. responsive duplicates) when the
    // environment has layout; jsdom has none (every offsetParent is null), so
    // fall back to the selector alone there.
    const hasLayout = document.body.getClientRects().length > 0;
    const focusables = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) =>
          !hasLayout || el.offsetParent !== null || el === document.activeElement
      );

    (focusOnOpenRef.current?.() ?? container).focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!onEscapeRef.current) return;
        e.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const nodes = focusables();
      if (nodes.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === container)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (current === last || current === container)) {
        // Tab from the dialog itself (tabindex=-1) or from its last control
        // wraps to the first one — explicit so it works in every environment
        // (and screen-reader users land on the first control, not the page).
        e.preventDefault();
        first.focus();
      } else if (current instanceof Node && !container.contains(current)) {
        // Focus escaped the dialog (e.g. programmatically) — pull it back.
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };

    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previouslyFocused?.focus?.();
    };
  }, [active, containerRef]);
}

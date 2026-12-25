import { useEffect } from "react";
import { ColorLabel, UserFlag, ViewMode } from "../types/cull";

interface ShortcutHandlers {
  enabled: boolean;
  onNavigate: (delta: number) => void;
  onNavigateVertical?: (direction: 1 | -1) => void;
  onSetRating: (rating: number) => void;
  onSetColor: (color: ColorLabel) => void;
  onSetFlag: (flag: UserFlag) => void;
  onSetViewMode: (mode: ViewMode) => void;
  onToggleLoupe: () => void;
  onToggleCompare: () => void;
  onToggleEyeZoom: () => void;
  onToggleStackExpand: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleAutoAdvance: () => void;
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers): void {
  useEffect(() => {
    if (!handlers.enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handlers.onRedo();
        else handlers.onUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handlers.onRedo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (e.repeat && (k === "p" || k === "x" || k === "u" || (k >= "0" && k <= "9"))) return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        handlers.onNavigate(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlers.onNavigate(-1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (handlers.onNavigateVertical) handlers.onNavigateVertical(1);
        else handlers.onNavigate(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (handlers.onNavigateVertical) handlers.onNavigateVertical(-1);
        else handlers.onNavigate(-1);
      } else if (k >= "0" && k <= "5") {
        e.preventDefault();
        handlers.onSetRating(Number(k));
      } else if (k === "6") {
        e.preventDefault();
        handlers.onSetColor("red");
      } else if (k === "7") {
        e.preventDefault();
        handlers.onSetColor("yellow");
      } else if (k === "8") {
        e.preventDefault();
        handlers.onSetColor("green");
      } else if (k === "9") {
        e.preventDefault();
        handlers.onSetColor("blue");
      } else if (k === "p" && e.shiftKey) {
        e.preventDefault();
        handlers.onSetColor("purple");
      } else if (k === "p") {
        e.preventDefault();
        handlers.onSetFlag("pick");
      } else if (k === "x") {
        e.preventDefault();
        handlers.onSetFlag("reject");
      } else if (k === "u") {
        e.preventDefault();
        handlers.onSetFlag("none");
      } else if (k === "g") {
        e.preventDefault();
        handlers.onSetViewMode("grid");
      } else if (k === "e" || (e.key === " " && target?.tagName !== "BUTTON")) {
        // Space on a focused button must activate that button (native
        // behavior), not toggle Loupe behind the user's back.
        e.preventDefault();
        handlers.onToggleLoupe();
      } else if (k === "c") {
        e.preventDefault();
        handlers.onToggleCompare();
      } else if (k === "z") {
        e.preventDefault();
        handlers.onToggleEyeZoom();
      } else if (k === "a") {
        e.preventDefault();
        handlers.onToggleAutoAdvance();
      } else if (k === "s") {
        e.preventDefault();
        handlers.onToggleStackExpand();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}

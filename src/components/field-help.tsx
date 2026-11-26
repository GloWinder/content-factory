"use client";

import { useEffect, useId, useRef, useState, type FocusEvent } from "react";
import { getUxHelp } from "@/lib/ux-help";

const PREFERRED_WIDTH = 280;
const VIEWPORT_MARGIN = 8;

type Placement = { align: "start" | "end"; maxWidth: number };

/**
 * Collision-aware positioning: align the popup to the trigger's start (left)
 * unless there is not enough room on the right, in which case align to the end
 * (right). The max width is clamped to the available space so the popup never
 * overflows the viewport.
 */
function computePlacement(rect: DOMRect, viewportWidth: number): Placement {
  const spaceRight = viewportWidth - rect.left - VIEWPORT_MARGIN;
  const spaceLeft = rect.right - VIEWPORT_MARGIN;
  if (spaceRight >= PREFERRED_WIDTH) {
    return { align: "start", maxWidth: Math.min(PREFERRED_WIDTH, spaceRight) };
  }
  if (spaceLeft >= PREFERRED_WIDTH) {
    return { align: "end", maxWidth: Math.min(PREFERRED_WIDTH, spaceLeft) };
  }
  if (spaceRight >= spaceLeft) {
    return { align: "start", maxWidth: spaceRight };
  }
  return { align: "end", maxWidth: spaceLeft };
}

export function FieldHelp({
  helpKey,
  label = "Что означает эта настройка?",
}: {
  helpKey: string;
  label?: string;
}) {
  const help = getUxHelp(helpKey);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement>({ align: "start", maxWidth: PREFERRED_WIDTH });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tooltipId = useId();

  const cancelTimers = () => {
    if (openTimer.current) clearTimeout(openTimer.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  };

  const applyPlacement = () => {
    const trigger = triggerRef.current;
    if (trigger) {
      setPlacement(computePlacement(trigger.getBoundingClientRect(), window.innerWidth));
    }
  };

  const openPopup = () => {
    cancelTimers();
    applyPlacement();
    setOpen(true);
  };

  const scheduleOpen = () => {
    cancelTimers();
    openTimer.current = setTimeout(() => {
      applyPlacement();
      setOpen(true);
    }, 80);
  };

  const scheduleClose = () => {
    cancelTimers();
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  };

  const handleTriggerBlur = (event: FocusEvent<HTMLButtonElement>) => {
    const next = event.relatedTarget as Node | null;
    // Keep the popup open while focus moves from the trigger into the popup
    // (e.g. onto the documentation link), so it is reachable via keyboard.
    if (next && popupRef.current?.contains(next)) return;
    scheduleClose();
  };

  const handlePopupBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && (triggerRef.current?.contains(next) || popupRef.current?.contains(next))) return;
    scheduleClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !popupRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  useEffect(() => cancelTimers, []);

  if (!help) return null;

  return (
    <span className="relative inline-flex align-middle">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onFocus={scheduleOpen}
        onBlur={handleTriggerBlur}
        onClick={() => (open ? setOpen(false) : openPopup())}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-line text-[10px] text-fog hover:text-paper focus:outline-none focus-visible:ring-1 focus-visible:ring-lime/60"
      >
        ?
      </button>
      {open && (
        <div
          ref={popupRef}
          id={tooltipId}
          role="tooltip"
          onMouseEnter={scheduleOpen}
          onMouseLeave={scheduleClose}
          onBlur={handlePopupBlur}
          className={`absolute top-5 z-30 rounded-lg border border-line bg-panel p-3 text-xs leading-relaxed text-fog-2 shadow-lg ${placement.align === "end" ? "right-0" : "left-0"}`}
          style={{ maxWidth: placement.maxWidth }}
        >
          <div className="font-medium text-paper">{help.title}</div>
          <p className="mt-1">{help.short}</p>
          {help.effect && <p className="mt-2"><span className="text-fog/60">Влияет:</span> {help.effect}</p>}
          {help.whenToChange && <p className="mt-1"><span className="text-fog/60">Когда менять:</span> {help.whenToChange}</p>}
          {help.safeDefault && <p className="mt-1"><span className="text-fog/60">Безопасное значение:</span> {help.safeDefault}</p>}
          {help.risk && <p className="mt-1"><span className="text-fog/60">Риск:</span> {help.risk}</p>}
          {help.scope && <p className="mt-1"><span className="text-fog/60">Область:</span> {help.scope}</p>}
          {help.costImpact && <p className="mt-1"><span className="text-fog/60">Стоимость:</span> {help.costImpact}</p>}
          {help.docsRoute && (
            <a href={help.docsRoute} className="mt-2 inline-block text-cyan underline hover:text-lime">
              Подробнее
            </a>
          )}
        </div>
      )}
    </span>
  );
}

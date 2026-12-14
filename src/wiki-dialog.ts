// Keep the native modal in the top layer until its exit animation finishes.
// This also works without discrete display/overlay transitions.
export const WIKI_DIALOG = [
  "fixed inset-0 m-auto w-[min(28rem,calc(100vw_-_2rem))] max-h-[calc(100dvh_-_2rem)] open:flex flex-col overflow-hidden rounded-xl border border-steel-500 bg-white p-0 text-ink-700 shadow-xl dark:border-ink-500 dark:bg-ink-800 dark:text-steel-400",
  "max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_1rem)] max-md:rounded-t-2xl max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0",
  "md:translate-y-1.5 md:scale-95 md:opacity-0 md:data-visible:translate-y-0 md:data-visible:scale-100 md:data-visible:opacity-100",
  "max-md:[translate:0_var(--wiki-drawer-y,100%)] max-md:data-visible:[translate:0_var(--wiki-drawer-y,0%)]",
  "transition-[opacity,translate,scale] duration-[var(--wiki-duration,280ms)] md:duration-[var(--wiki-duration,160ms)] ease-[var(--wiki-ease,cubic-bezier(0.32,0.72,0,1))] data-swiping:duration-0 motion-reduce:transition-none",
  "backdrop:bg-black/65 backdrop:backdrop-blur-sm backdrop:[opacity:var(--wiki-progress,0)] data-visible:backdrop:[opacity:var(--wiki-progress,1)] backdrop:transition-opacity backdrop:duration-[var(--wiki-duration,280ms)] md:backdrop:duration-[var(--wiki-duration,160ms)] backdrop:ease-[var(--wiki-ease,cubic-bezier(0.32,0.72,0,1))] data-swiping:backdrop:duration-0 motion-reduce:backdrop:transition-none",
  "[&_[hidden]]:hidden!",
].join(" ");

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
interface Swipe {
  id: number;
  x: number;
  y: number;
  height: number;
  startOffset: number;
  offset: number;
  active: boolean;
  samples: { y: number; time: number }[];
}

export interface WikiDialogController {
  close(): void;
  destroy(): void;
}

export function openWikiDialog(
  dialog: HTMLDialogElement,
  onClose: () => void,
): WikiDialogController {
  const mobile = matchMedia("(width < 48rem)");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const scroll = dialog.querySelector<HTMLElement>("[data-dialog-scroll]")!;
  const listeners = new AbortController();
  const { signal } = listeners;
  let swipe: Swipe | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closing = false;
  let disposed = false;
  let outsideDown = false;
  let suppressClickUntil = 0;

  function clearTiming() {
    clearTimeout(timer);
    timer = undefined;
    dialog.style.removeProperty("--wiki-duration");
    dialog.style.removeProperty("--wiki-ease");
  }
  function clearSwipe() {
    swipe = undefined;
    dialog.removeAttribute("data-swiping");
    dialog.style.removeProperty("--wiki-drawer-y");
    dialog.style.removeProperty("--wiki-progress");
  }
  function paint(state: Swipe, y: number, time: number) {
    if (y !== state.samples.at(-1)?.y) {
      state.samples.push({ y, time });
      while (state.samples.length > 2 && state.samples[1].time < time - 100) {
        state.samples.shift();
      }
    }
    state.offset = clamp(state.startOffset + y - state.y, 0, state.height);
    dialog.style.setProperty("--wiki-drawer-y", `${state.offset}px`);
    dialog.style.setProperty(
      "--wiki-progress",
      String(1 - state.offset / state.height),
    );
  }
  function velocityOf(state: Swipe, time: number) {
    const last = state.samples.at(-1)!;
    if (time - last.time > 80) return 0;
    const first =
      state.samples.find((sample) => last.time - sample.time <= 90) ?? last;
    const elapsed = last.time - first.time;
    return elapsed > 0 ? clamp((last.y - first.y) / elapsed, -2.5, 2.5) : 0;
  }
  function settle(dismiss: boolean, velocity = 0) {
    if (closing || disposed) return;
    const state = swipe;
    // Commit the current position before restoring transitions and removing
    // the drag variables. Neither the panel nor its content fades on mobile.
    dialog.getBoundingClientRect();
    getComputedStyle(dialog, "::backdrop").opacity;
    clearTiming();
    let duration = mobile.matches ? 280 : 160;
    if (state?.active && mobile.matches) {
      const remaining = Math.abs((dismiss ? state.height : 0) - state.offset);
      const toward = velocity * (dismiss ? 1 : -1);
      duration = Math.round(
        clamp(
          120 + 220 * remaining / state.height - 45 * Math.max(0, toward),
          120,
          340,
        ),
      );
      const slope = toward > 0 && remaining > 0
        ? clamp(0.2 * toward * duration / remaining, 0, 1)
        : toward < 0
        ? 0
        : 0.45;
      dialog.style.setProperty(
        "--wiki-ease",
        `cubic-bezier(0.2, ${slope}, 0.2, 1)`,
      );
      suppressClickUntil = performance.now() + 400;
    }
    dialog.style.setProperty("--wiki-duration", `${duration}ms`);
    if (dismiss) {
      closing = true;
      dialog.removeAttribute("data-visible");
      dialog.setAttribute("data-closing", "");
    }
    clearSwipe();
    if (reducedMotion.matches) {
      if (dismiss && dialog.open) dialog.close();
      else clearTiming();
    } else {
      // Do not call close() until the panel and backdrop have finished.
      // A timer also covers cases where no transitionend event is produced.
      timer = setTimeout(() => {
        if (dismiss && dialog.open) dialog.close();
        else clearTiming();
      }, duration + 32);
    }
  }
  function close() {
    settle(true);
  }
  function cancelSwipe() {
    if (swipe?.active) settle(false);
    else clearSwipe();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    listeners.abort();
    clearTiming();
    clearSwipe();
    dialog.removeAttribute("data-visible");
    dialog.removeAttribute("data-closing");
  }
  function outside(event: MouseEvent) {
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom;
  }

  // Native Escape/platform back requests are cancellable on a dialog, unlike
  // a popover's closing beforetoggle. Defer the real native close until exit.
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  }, { signal });
  dialog.addEventListener("close", () => {
    if (disposed) return;
    dispose();
    onClose();
  }, { signal, once: true });
  dialog.addEventListener("pointerdown", (event) => {
    outsideDown = event.target === dialog && outside(event);
  }, { signal });
  dialog.addEventListener("click", (event) => {
    if (closing || performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (outsideDown && event.target === dialog && outside(event)) close();
    outsideDown = false;
  }, { signal, capture: true });

  // The visual handle is not an extra button. Swipe from the header or a
  // non-interactive surface at the top of the scroll region. Preserve normal
  // scrolling, Markdown selection, links, and all existing action buttons.
  dialog.addEventListener("touchstart", (event) => {
    if (swipe) {
      if (event.touches.length !== 1) cancelSwipe();
      return;
    }
    if (!mobile.matches || closing || event.touches.length !== 1) return;
    const target = event.target;
    if (
      !(target instanceof Element) ||
      target.closest(
        "button, a, textarea, input, select, summary, [contenteditable=true]",
      )
    ) return;
    if (scroll.contains(target) && scroll.scrollTop > 0) return;
    const touch = event.changedTouches[0];
    const rect = dialog.getBoundingClientRect();
    if (
      !touch || !rect.height || outsideDown || touch.clientY < rect.top ||
      touch.clientY > rect.bottom
    ) return;
    swipe = {
      id: touch.identifier,
      x: touch.clientX,
      y: touch.clientY,
      height: rect.height,
      startOffset: 0,
      offset: 0,
      active: false,
      samples: [{ y: touch.clientY, time: event.timeStamp }],
    };
  }, { passive: true, signal });
  dialog.addEventListener("touchmove", (event) => {
    const state = swipe;
    if (!state || closing) return;
    const touch = [...event.touches].find((item) =>
      item.identifier === state.id
    );
    if (!touch || event.touches.length !== 1) {
      cancelSwipe();
      return;
    }
    if (!state.active) {
      const dx = touch.clientX - state.x, dy = touch.clientY - state.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (dy <= 0 || dy <= Math.abs(dx) || !event.cancelable) {
        clearSwipe();
        return;
      }
      // Re-grab a settling/opening drawer at its actual rendered position.
      const rect = dialog.getBoundingClientRect();
      state.height = rect.height;
      state.startOffset = clamp(rect.bottom - innerHeight, 0, rect.height);
      state.active = true;
      clearTiming();
      dialog.setAttribute("data-swiping", "");
    }
    if (event.cancelable) event.preventDefault();
    paint(state, touch.clientY, event.timeStamp);
  }, { passive: false, signal });
  dialog.addEventListener("touchend", (event) => {
    const state = swipe;
    if (!state) return;
    const touch = [...event.changedTouches].find((item) =>
      item.identifier === state.id
    );
    if (!touch) return;
    if (!state.active) {
      clearSwipe();
      return;
    }
    if (event.cancelable) event.preventDefault();
    paint(state, touch.clientY, event.timeStamp);
    const velocity = velocityOf(state, event.timeStamp);
    const projected = state.offset +
      (Math.abs(touch.clientY - state.y) >= 12 ? velocity * 150 : 0);
    settle(projected >= state.height * 0.35, velocity);
  }, { passive: false, signal });
  dialog.addEventListener("touchcancel", cancelSwipe, {
    passive: true,
    signal,
  });
  globalThis.addEventListener("blur", cancelSwipe, { signal });
  mobile.addEventListener("change", cancelSwipe, { signal });
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches && closing && dialog.open) dialog.close();
  }, { signal });

  document.body.append(dialog);
  dialog.showModal();
  // Flush the initial state before animating in; no @starting-style or
  // discrete display/overlay transition is required in either direction.
  dialog.getBoundingClientRect();
  getComputedStyle(dialog, "::backdrop").opacity;
  dialog.setAttribute("data-visible", "");
  return {
    close,
    destroy() {
      dispose();
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}

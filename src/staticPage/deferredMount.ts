/**
 * Mounts the app over a prerendered page on the first input instead of at
 * load (issue #405). A reader who only reads never pays for React, the router,
 * the catalog data or the guide registry. The first input that needs the app
 * starts the download. The app mounts when it is ready and no press is in
 * progress.
 *
 * The mount replaces the static DOM, so whatever the visitor started on it
 * carries over: scroll positions, the focused field with its text and caret,
 * a button click no static handler served, replayed on the app's matching
 * button, and the state the static handlers changed (staticPage.ts).
 */

/** Finds an element again after the mount: its id, or its position under the nearest ancestor with an id. */
interface ElementLocator {
  scopeId: string | null;
  selector: string;
  index: number;
}

const cssEscape = (value: string): string => (
  typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value.replace(/["\\]/g, '\\$&')
);

const selectorFor = (element: Element): string => {
  const tag = element.tagName.toLowerCase();
  const label = element.getAttribute('aria-label');
  if (label) return `${tag}[aria-label="${cssEscape(label)}"]`;
  const stableClass = Array.from(element.classList).find(name => !/^(active|is-|seo-)/.test(name));
  return stableClass ? `${tag}.${cssEscape(stableClass)}` : tag;
};

export const locateElement = (root: HTMLElement, element: Element): ElementLocator | null => {
  if (!root.contains(element) || element === root) return null;
  if (element.id) return { scopeId: element.id, selector: '', index: 0 };
  let scope = element.parentElement?.closest<HTMLElement>('[id]') ?? null;
  if (scope && (scope === root || !root.contains(scope))) scope = null;
  const container = scope ?? root;
  const selector = selectorFor(element);
  const index = Array.from(container.querySelectorAll(selector)).indexOf(element);
  return index === -1 ? null : { scopeId: scope?.id ?? null, selector, index };
};

export const resolveElement = (root: HTMLElement, locator: ElementLocator): HTMLElement | null => {
  const scope = locator.scopeId ? document.getElementById(locator.scopeId) : root;
  if (!scope || !root.contains(scope)) return null;
  if (!locator.selector) return scope;
  return (scope.querySelectorAll<HTMLElement>(locator.selector)[locator.index]) ?? null;
};

interface FocusSnapshot {
  locator: ElementLocator;
  value?: string;
  selection?: [number | null, number | null];
}

const isTextField = (element: Element): element is HTMLInputElement | HTMLTextAreaElement => (
  element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(element.type))
);

const snapshotFocus = (root: HTMLElement): FocusSnapshot | null => {
  const active = document.activeElement;
  if (!active || active === document.body) return null;
  const locator = locateElement(root, active);
  if (!locator) return null;
  if (!isTextField(active) || active.readOnly) return { locator };
  let selection: [number | null, number | null] | undefined;
  try {
    selection = [active.selectionStart, active.selectionEnd];
  } catch {
    // type="email" and friends expose no selection.
  }
  return { locator, value: active.value, selection };
};

/** Writes a value the way typing does, so a React-controlled field's onChange sees it. */
export const setFieldValue = (field: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

const restoreFocus = (root: HTMLElement, snapshot: FocusSnapshot | null): void => {
  if (!snapshot) return;
  const element = resolveElement(root, snapshot.locator);
  if (!element) return;
  if (snapshot.value && isTextField(element) && !element.readOnly && element.value !== snapshot.value) {
    setFieldValue(element, snapshot.value);
  }
  element.focus({ preventScroll: true });
  if (snapshot.selection && isTextField(element)) {
    try {
      element.setSelectionRange(snapshot.selection[0], snapshot.selection[1]);
    } catch {
      // Not every input type supports a selection.
    }
  }
};

/** Scroll offsets of the page and the containers that actually scrolled. */
const snapshotScroll = (root: HTMLElement, scrollers: Set<HTMLElement>) =>
  Array.from(scrollers)
    .filter(element => element.scrollTop !== 0 || element.scrollLeft !== 0)
    .flatMap(element => {
      const locator = locateElement(root, element);
      return locator ? [{ locator, top: element.scrollTop, left: element.scrollLeft }] : [];
    });

const restoreScroll = (root: HTMLElement, snapshot: ReturnType<typeof snapshotScroll>): void => {
  for (const { locator, top, left } of snapshot) {
    const element = resolveElement(root, locator);
    if (element) {
      element.scrollTop = top;
      element.scrollLeft = left;
    }
  }
};

export const readRouteScroll = (panel: HTMLElement | null) => ({
  panelX: panel?.scrollLeft ?? 0,
  panelY: panel?.scrollTop ?? 0,
});

export const prerenderedScrollPositions = new Map<string, ReturnType<typeof readRouteScroll>>();

// The prerendered page can follow a native link before the router mounts.
// Keep scroll with the history entry so it survives a new document on Back or Forward.
export const readHistoryScroll = (): ReturnType<typeof readRouteScroll> | undefined => {
  const saved = window.history.state?.routeScroll;
  if (!saved) return undefined;
  // Older reading pages saved their offset on the document.
  return { panelX: saved.panelX, panelY: saved.panelY || saved.windowY || 0 };
};

export const saveHistoryScroll = (panel: HTMLElement | null) => {
  window.history.replaceState({ ...window.history.state, routeScroll: readRouteScroll(panel) }, '');
};

const STATIC_HISTORY_PUSH_EVENT = 'mcptest-static-history-push';

/** An in-document static control creates the same keyed entry the router will
 * adopt. Notify the deferred mount while the outgoing DOM/scroll still exist. */
export const pushStaticHistoryEntry = (url: URL, panel: HTMLElement | null): void => {
  saveHistoryScroll(panel);
  const idx = (window.history.state?.idx ?? 0) + 1;
  window.history.pushState({ idx, key: `static-${Math.random().toString(36).slice(2)}`, usr: null }, '', url);
  window.dispatchEvent(new Event(STATIC_HISTORY_PUSH_EVENT));
};

// Give native fragment entries a key BrowserRouter will reuse after mounting.
// Replacing state leaves the native link, URL and history entry intact.
const keyStaticEntry = (index: number): string => {
  const state = window.history.state;
  if (state?.key) return state.key;
  const key = `static-${Math.random().toString(36).slice(2)}`;
  window.history.replaceState({ ...state, key, idx: state?.idx ?? index }, '');
  return key;
};

const isFormField = (target: EventTarget | null): boolean => (
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
);

export interface DeferredMountOptions {
  root: HTMLElement;
  /** Downloads what the mount needs; resolves to the function that renders the app and resolves after its first commit. */
  prepare: () => Promise<() => Promise<void>>;
  /** Clicks a static handler fully served; not replayed after the mount. */
  isHandled?: (element: Element) => boolean;
  /** Reads state the static handlers changed, just before the mount; the returned function applies it to the app. */
  snapshotState?: (root: HTMLElement) => () => void;
  /** Whether this input needs the app. */
  shouldStartOnInput?: (event: Event) => boolean;
}

/** Waits for the first input, then mounts. Returns a function that starts the mount immediately. */
export const deferMountUntilInput = ({
  root, prepare, isHandled = () => false, snapshotState = () => () => {}, shouldStartOnInput = () => true,
}: DeferredMountOptions): (() => void) => {
  let started = false;
  let pressed = false;
  let clickedButton: Element | null = null;
  let render: Awaited<ReturnType<DeferredMountOptions['prepare']>> | null = null;
  let mounted = false;
  let mountScheduled = false;

  const staticPage = root.firstElementChild;
  let entryKey = keyStaticEntry(0);
  const panel = staticPage?.querySelector<HTMLElement>('.main-content') ?? null;
  // Reading scrollTop on every catalog descendant forces layout for rows
  // whose contents the browser would otherwise skip (content-visibility).
  const scrollers = new Set(root.querySelectorAll<HTMLElement>('.main-content, .desktop-sidebar, .mobile-sidebar'));
  const recordScroller = (event: Event) => {
    if (event.target instanceof HTMLElement) scrollers.add(event.target);
  };
  root.addEventListener('scroll', recordScroller, { capture: true, passive: true });
  const saveOnPageHide = () => {
    if (panel?.isConnected) saveHistoryScroll(panel);
  };
  let saved = readHistoryScroll();
  const restoreEntryKey = entryKey;
  const restoreSavedPanelScroll = () => {
    if (!saved || !panel?.isConnected || window.history.state?.key !== restoreEntryKey) return;
    // The catalog lays out its offscreen rows as they enter the viewport.
    // Keep scroll anchoring from shifting the saved offset during that layout.
    const overflowAnchor = panel.style.overflowAnchor;
    panel.style.overflowAnchor = 'none';
    panel.scrollTop = saved.panelY;
    panel.scrollLeft = saved.panelX;
    saved = undefined;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => { panel.style.overflowAnchor = overflowAnchor; });
    });
  };
  const restoreOnPageShow = () => {
    window.requestAnimationFrame(restoreSavedPanelScroll);
  };
  window.addEventListener('pagehide', saveOnPageHide);
  if (saved) {
    // Wait for the static document and its styles to lay out before restoring.
    if (document.readyState === 'complete') restoreOnPageShow();
    else window.addEventListener('pageshow', restoreOnPageShow, { once: true });
  }
  let entryIndex = window.history.state?.idx ?? 0;
  let navigationCount = 0;
  const saveStaticPosition = () => {
    if (!staticPage?.isConnected) return;
    navigationCount += 1;
    // Both popstate and a static pager push arrive before the incoming
    // entry's content/scroll is restored; record the outgoing position.
    prerenderedScrollPositions.set(entryKey, readRouteScroll(panel));
    entryKey = keyStaticEntry(entryIndex + 1);
    entryIndex = window.history.state?.idx ?? entryIndex;
  };
  window.addEventListener('popstate', saveStaticPosition, { capture: true });
  window.addEventListener(STATIC_HISTORY_PUSH_EVENT, saveStaticPosition, { capture: true });

  const listeners: [string, EventListener][] = [];
  const listen = (type: string, listener: EventListener) => {
    document.addEventListener(type, listener, { capture: true, passive: true });
    listeners.push([type, listener]);
  };
  const removeListeners = () => {
    for (const [type, listener] of listeners) document.removeEventListener(type, listener, { capture: true });
  };

  const mountWhenIdle = () => {
    if (!render || mounted || mountScheduled || pressed) return;
    mountScheduled = true;
    // After the click the release belongs to has been dispatched to the static element.
    window.setTimeout(() => {
      mountScheduled = false;
      // Another press may have started since the chunk resolved (or the last
      // release queued this timer). Keep the static handlers until its click
      // has run; the next release will schedule a fresh mount.
      if (pressed) return;
      mounted = true;
      // The mount replaces the scrolling panel too; a reader keeps their place.
      restoreSavedPanelScroll();
      const scroll = snapshotScroll(root, scrollers);
      root.removeEventListener('scroll', recordScroller, { capture: true });
      prerenderedScrollPositions.set(entryKey, readRouteScroll(panel));
      const scrollNavigationCount = navigationCount;
      const focus = snapshotFocus(root);
      const restoreState = snapshotState(root);
      // Decided now: the static handlers run after this capture-phase listener saw the click.
      let click = clickedButton && !isHandled(clickedButton) ? locateElement(root, clickedButton) : null;
      removeListeners();
      // The static page stays until the app's first commit. A click in that
      // window (a slow device, or the Connect press right after typing) would
      // otherwise land on a button the app never sees: the last one no static
      // handler served is replayed too.
      // Only clicks on the static page: one on the app's own DOM is the app's.
      let lateClick: { button: Element; locator: ElementLocator | null } | null = null;
      const recordLateClick = (event: Event) => {
        const button = (event.target as Element | null)?.closest?.('button');
        if (!button || !staticPage?.isConnected || !staticPage.contains(button)) return;
        lateClick = { button, locator: locateElement(root, button) };
      };
      document.addEventListener('click', recordLateClick, { capture: true, passive: true });
      const stopRecording = () => {
        document.removeEventListener('click', recordLateClick, { capture: true });
        window.removeEventListener('popstate', saveStaticPosition, { capture: true });
        window.removeEventListener(STATIC_HISTORY_PUSH_EVENT, saveStaticPosition, { capture: true });
      };
      render!()
        .then(() => {
          stopRecording();
          window.removeEventListener('pagehide', saveOnPageHide);
          window.removeEventListener('pageshow', restoreOnPageShow);
          if (lateClick && !isHandled(lateClick.button)) click = lateClick.locator;
          if (navigationCount !== scrollNavigationCount) {
            // BrowserRouter may have read the previous entry before it subscribed
            // to popstate at commit. Give it the latest entry after subscribing.
            window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
          } else if (window.history.state?.key === entryKey) {
            restoreScroll(root, scroll);
          }
          restoreFocus(root, focus);
          restoreState();
          if (click) resolveElement(root, click)?.click();
        })
        .catch(error => {
          stopRecording();
          console.error('[Startup] The app failed to mount over the static page.', error);
        });
    }, 0);
  };

  const start = () => {
    if (started) return;
    started = true;
    prepare()
      .then((ready) => {
        render = ready;
        mountWhenIdle();
      })
      .catch((error) => {
        // The static page keeps working; the next input tries again.
        started = false;
        console.warn('[Startup] Could not load the app.', error);
      });
  };

  listen('pointerdown', event => {
    pressed = true;
    if (shouldStartOnInput(event)) start();
  });
  const release = () => {
    pressed = false;
    mountWhenIdle();
  };
  listen('pointerup', release);
  listen('pointercancel', release);
  listen('keydown', event => { if (shouldStartOnInput(event)) start(); });
  listen('focusin', (event) => {
    if (isFormField(event.target) && shouldStartOnInput(event)) start();
  });
  listen('click', (event) => {
    const button = (event.target as Element | null)?.closest?.('button');
    if (button && root.contains(button)) clickedButton = button;
  });

  return start;
};

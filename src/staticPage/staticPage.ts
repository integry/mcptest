import { enhanceEngagement } from '../utils/pageEngagement';
/**
 * Prerendered content pages (guides, docs articles, the Learn index, server
 * profiles) are complete in their static HTML: the generator renders the app
 * shell around the page body. React does not mount over them at load
 * (issue #405); src/main.tsx defers the mount until the first input. Until
 * then these vanilla handlers make the static controls work: the theme
 * toggle, the sidebar group toggles, code copy buttons, the `/`
 * search shortcut, guide link analytics and the page view. Other buttons (the
 * mobile menu, whose drawer only exists in the app) are replayed on the app
 * once the input that started the mount has mounted it (deferredMount.ts).
 *
 * Handlers are attached to the static shell element, which the React mount
 * removes, so they never run alongside the app's own.
 */
import { MENU_OPEN_CLASS } from '../utils/layoutState';
import { logPageView, recordStaticPageEvent, trackEvent, trackGuideLinkClick } from '../utils/analytics';
import { handleCodeCopyClick, handleCopyFromClick } from '../utils/codeCopy';
import { setFieldValue } from './deferredMount';
import { getPrerenderedCatalog, STATIC_CATALOG_SEARCH_ATTRIBUTE, STATIC_SEARCH_EDITED_ATTRIBUTE } from './prerenderedCatalog';

/** Set by scripts/generate-seo-pages.js on the shell of pages that mount on first input. */
export const DEFERRED_MOUNT_ATTRIBUTE = 'data-deferred-mount';

/** The static shell of a page whose React mount is deferred, or null. */
export const getDeferredStaticPage = (root: HTMLElement | null): HTMLElement | null => {
  const shell = root?.firstElementChild;
  return shell instanceof HTMLElement && shell.hasAttribute(DEFERRED_MOUNT_ATTRIBUTE) ? shell : null;
};

/** Elements whose click a static handler has fully served; the deferred mount does not replay them. */
const handledClicks = new WeakSet<Element>();
export const isHandledByStaticPage = (element: Element): boolean => handledClicks.has(element);

const toggleTheme = (): void => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('theme', next);
  } catch {
    // The toggle still applies for this page view.
  }
  trackEvent('theme_changed', { theme_name: next });
};

/** Marks a sidebar group the visitor opened or closed on the static page. */
const TOGGLED_GROUP_ATTRIBUTE = 'data-static-toggled';

const toggleGroup = (button: Element): void => {
  const body = document.getElementById(button.getAttribute('aria-controls') || '');
  if (!body) return;
  const expanded = button.getAttribute('aria-expanded') !== 'true';
  button.setAttribute('aria-expanded', String(expanded));
  body.hidden = !expanded;
  button.setAttribute(TOGGLED_GROUP_ATTRIBUTE, '');
};

/** Marks a radio group whose choice carries over to the app, such as the server page's client switcher. */
export const CARRIED_CHOICE_ATTRIBUTE = 'data-carry-choice';

/**
 * The static page switches these radio groups with CSS alone; the app renders
 * them from its default. A choice the visitor made here is clicked again on
 * the app's radio with the same id.
 */
const snapshotRadioChoices = (root: HTMLElement): (() => void) => {
  const chosen = Array.from(root.querySelectorAll<HTMLInputElement>(`[${CARRIED_CHOICE_ATTRIBUTE}] input[type="radio"]:checked`))
    .filter(input => input.id && !input.defaultChecked)
    .map(input => input.id);
  return () => {
    for (const id of chosen) {
      const input = document.getElementById(id);
      if (input instanceof HTMLInputElement && root.contains(input) && !input.checked) input.click();
    }
  };
};

/**
 * Called just before the deferred mount replaces the static page; returns
 * what to apply once the app has rendered. The app's sidebar groups
 * (ContentTrackNav's tracks, SideNav's dashboards) start from the route's
 * defaults, so a group the visitor toggled here would snap back: each one
 * whose final state differs is toggled again on the app's own button.
 * A collapsed sidebar shows no group bodies, and the app's toggles expand it
 * there, so nothing carries over while it is collapsed.
 */
export const snapshotStaticPageState = (root: HTMLElement): (() => void) => {
  const restoreChoices = snapshotRadioChoices(root);
  const setup = root.querySelector<HTMLDetailsElement>('#server-client-setup');
  const summaryFocused = setup?.querySelector('summary') === document.activeElement;
  const server = setup?.closest<HTMLElement>('[data-server-id]')?.dataset.serverId;
  const endpoint = root.querySelector<HTMLInputElement>('.seo-landing-fallback #serverUrl');
  // The editable static input buffers typing while React downloads. Keep the
  // node until the first commit so even edits after this snapshot survive,
  // including a search the visitor blurred before the swap.
  const inlineFields = Array.from(root.querySelectorAll<HTMLInputElement>('[data-inline-test] input'));
  const search = root.querySelector<HTMLInputElement>('#catalog-search');
  const searchFocused = search !== null && document.activeElement === search;
  const restoreInputs = () => {
    restoreChoices();
    const mounted = root.querySelector<HTMLDetailsElement>('#server-client-setup');
    if (setup && mounted && server && mounted.closest<HTMLElement>('[data-server-id]')?.dataset.serverId === server) {
      mounted.open = setup.open;
      if (summaryFocused) mounted.querySelector('summary')?.focus({ preventScroll: true });
    }
    stopStaticSetup();
    stopStaticSetup = () => {};
    const appEndpoint = root.querySelector<HTMLInputElement>('#serverUrl');
    if (endpoint && appEndpoint && endpoint.value !== appEndpoint.value) {
      setFieldValue(appEndpoint, endpoint.value);
    }
    for (const inline of inlineFields) {
      const field = document.getElementById(inline.id);
      if (!(field instanceof HTMLInputElement)) continue;
      setFieldValue(field, inline.value);
      if (inline.getAttribute('aria-invalid') === 'true') {
        field.setAttribute('aria-invalid', 'true');
        const error = document.getElementById(`${inline.id}-error`);
        if (error) error.hidden = false;
      }
    }
    const appSearch = root.querySelector<HTMLInputElement>('#catalog-search');
    // An untouched fallback is empty even for a filtered URL; React's URL
    // state wins unless the visitor actually edited the static search.
    if (!search?.hasAttribute(STATIC_SEARCH_EDITED_ATTRIBUTE) || !appSearch) return;
    if (appSearch.value !== search.value) setFieldValue(appSearch, search.value);
    if (searchFocused) {
      appSearch.setSelectionRange(search.selectionStart, search.selectionEnd);
    }
  };
  const groups = Array.from(root.querySelectorAll(`.sidenav-group-toggle[aria-controls][${TOGGLED_GROUP_ATTRIBUTE}]`))
    .map(button => ({ controls: button.getAttribute('aria-controls')!, expanded: button.getAttribute('aria-expanded') === 'true' }));
  return () => {
    restoreInputs();
    for (const { controls, expanded } of groups) {
      const button = Array.from(root.querySelectorAll<HTMLElement>('.sidenav-group-toggle[aria-controls]'))
        .find(candidate => candidate.getAttribute('aria-controls') === controls);
      if (button && (button.getAttribute('aria-expanded') === 'true') !== expanded) button.click();
    }
  };
};

const isEditable = (target: EventTarget | null): boolean => (
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
);

/** The `/` shortcut of guide search (components/learn/guideSearchShortcut.ts), on content views only. */
const focusGuideSearch = (shell: HTMLElement, event: KeyboardEvent): void => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
  if (isEditable(event.target) || isEditable(document.activeElement)) return;
  if (document.body.classList.contains(MENU_OPEN_CLASS)) return;
  const field = Array.from(shell.querySelectorAll<HTMLInputElement>('input.guide-search-input[aria-keyshortcuts="/"]'))
    .sort((left, right) => Number(right.closest('.guide-search--page') !== null) - Number(left.closest('.guide-search--page') !== null))
    .find(input => input.offsetParent !== null);
  if (!field) return;
  event.preventDefault();
  field.focus();
};

/** Sends the page view (and guide view) the app would send on its first render. */
const reportPageView = (shell: HTMLElement): void => {
  const path = window.location.pathname;
  const title = shell.dataset.pageViewTitle;
  if (title) {
    logPageView(path, title);
    recordStaticPageEvent(`page_view:${path}`);
  }
  const slug = shell.dataset.guideSlug;
  const track = shell.dataset.guideTrack;
  if (slug && track) {
    trackEvent('guide_view', { slug, track });
    recordStaticPageEvent(`guide_view:${slug}`);
  }
};

let stopStaticSetup = () => {};

/** Wires the static page's controls. */
export const enhanceStaticPage = (shell: HTMLElement, onCatalogUnavailable?: () => void): void => {
  const setup = shell.querySelector<HTMLDetailsElement>('#server-client-setup');
  if (setup) {
    // Only server profiles need this, so it stays out of the initial graph
    // every prerendered page loads (scripts/bundle-graph.test.js budget).
    stopStaticSetup();
    let stopped = false;
    let stop = () => { stopped = true; };
    stopStaticSetup = () => stop();
    void import('../utils/serverProfileBehavior').then(({ enableProfileSetup, enableRelatedLogos }) => {
      if (stopped) return;
      const stopSetup = enableProfileSetup(setup);
      const stopLogos = enableRelatedLogos(shell);
      stop = () => { stopSetup(); stopLogos(); };
    });
  }

  const endpoint = shell.querySelector<HTMLInputElement>('.seo-landing-fallback #serverUrl');
  const connect = shell.querySelector<HTMLButtonElement>('#connectBtn');
  // Enter submits like the button. The click is replayed on the app's Connect
  // after the mount, which validates the URL (LandingHero).
  endpoint?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      connect?.click();
    }
  });

  const search = shell.querySelector<HTMLInputElement>('#catalog-search');
  if (search) {
    search.addEventListener('input', () => search.setAttribute(STATIC_SEARCH_EDITED_ATTRIBUTE, ''));
    const field = search.closest(`[${STATIC_CATALOG_SEARCH_ATTRIBUTE}]`);
    const catalog = getPrerenderedCatalog(window.location.pathname);
    if (field && catalog) {
      void import('./catalogSearch').then(({ enhanceCatalogSearch }) => {
        if (shell.isConnected) enhanceCatalogSearch(shell, search, catalog, element => handledClicks.add(element), onCatalogUnavailable);
      }).catch(() => field.removeAttribute(STATIC_CATALOG_SEARCH_ATTRIBUTE));
    } else {
      field?.removeAttribute(STATIC_CATALOG_SEARCH_ATTRIBUTE);
    }
  }

  const guideSlug = shell.dataset.guideSlug;
  const trackGuideLinks = guideSlug ? trackGuideLinkClick(guideSlug) : undefined;

  shell.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (!target?.closest) return;
    if (handleCodeCopyClick(event)) {
      handledClicks.add(target.closest('.reading-code-copy')!);
      return;
    }
    if (handleCopyFromClick(event)) {
      handledClicks.add(target.closest('button[data-copy-from]')!);
      return;
    }
    if (trackGuideLinks && target.closest('article.reading-article')) trackGuideLinks(event);

    const button = target.closest('button');
    if (!button) return;
    if (button.closest('[data-inline-test]')) { handledClicks.add(button); return; }
    if (button.matches('.app-theme-toggle')) {
      toggleTheme();
    } else if (button.matches('.sidenav-group-toggle[aria-controls]')) {
      toggleGroup(button);
    } else {
      return;
    }
    handledClicks.add(button);
  });

  shell.addEventListener('keydown', event => focusGuideSearch(shell, event));
  // The shortcut also works before anything on the page has focus.
  const onDocumentKeydown = (event: KeyboardEvent) => {
    if (!shell.isConnected) {
      document.removeEventListener('keydown', onDocumentKeydown);
      return;
    }
    if (!shell.contains(event.target as Node)) focusGuideSearch(shell, event);
  };
  document.addEventListener('keydown', onDocumentKeydown);

  enhanceEngagement(shell, true, path => { window.location.href = path; });
  reportPageView(shell);
};

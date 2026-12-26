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
export const TOGGLED_GROUP_ATTRIBUTE = 'data-static-toggled';

const toggleGroup = (button: Element): void => {
  const body = document.getElementById(button.getAttribute('aria-controls') || '');
  if (!body) return;
  const expanded = button.getAttribute('aria-expanded') !== 'true';
  button.setAttribute('aria-expanded', String(expanded));
  body.hidden = !expanded;
  button.setAttribute(TOGGLED_GROUP_ATTRIBUTE, '');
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

/** Release the profile's static-only listeners when the app adopts the page. */
export const releaseStaticSetup = (): void => {
  stopStaticSetup();
  stopStaticSetup = () => {};
};

/** Wires the static page's controls. */
export const enhanceStaticPage = (shell: HTMLElement, onCatalogUnavailable?: () => void, catalogMounting = false): void => {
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
        if (shell.isConnected) enhanceCatalogSearch(shell, search, catalog, element => handledClicks.add(element), onCatalogUnavailable, catalogMounting);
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

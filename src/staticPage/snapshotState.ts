import { setFieldValue } from './deferredMount';
import { STATIC_SEARCH_EDITED_ATTRIBUTE } from './prerenderedCatalog';
import { TOGGLED_GROUP_ATTRIBUTE, releaseStaticSetup } from './staticPage';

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
    releaseStaticSetup();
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

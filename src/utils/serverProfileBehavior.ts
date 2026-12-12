/** Keep bookmark navigation functional before and after the app mounts. */
export function enableProfileSetup(setup: HTMLDetailsElement) {
  function reveal() {
    const target = document.getElementById(location.hash.slice(1));
    if (!target || !setup.contains(target)) return;
    setup.open = true;
    target.scrollIntoView?.({ block: 'start' });
  }
  reveal();
  window.addEventListener('hashchange', reveal);
  return () => window.removeEventListener('hashchange', reveal);
}

export function enableRelatedLogos(profile: HTMLElement) {
  const hideFailed = ({ target }: Event) => {
    if (target instanceof HTMLImageElement && target.matches('.server-related-mark img')) target.remove();
  };
  profile.addEventListener('error', hideFailed, true);
  profile.querySelectorAll<HTMLImageElement>('.server-related-mark img').forEach(image => {
    if (image.complete && !image.naturalWidth) image.remove();
  });
  return () => profile.removeEventListener('error', hideFailed, true);
}

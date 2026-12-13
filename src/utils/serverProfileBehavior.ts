/** Keep bookmark navigation functional before and after the app mounts. */
export function enableProfileSetup(setup: HTMLDetailsElement) {
  const profile = setup.closest<HTMLElement>('.server-profile');
  function reveal(hash: string, scroll: boolean) {
    const target = document.getElementById(hash.slice(1));
    if (!target || !setup.contains(target)) return;
    setup.open = true;
    if (scroll) target.scrollIntoView?.({ block: 'start' });
  }
  const followHash = () => reveal(location.hash, true);
  // Router navigation via pushState and repeat activations of the same
  // bookmark do not emit hashchange. Only open here: the router must save
  // the current reading position for Back before it scrolls to the target.
  function followLink(event: MouseEvent) {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
    if (link && !link.target && !link.hasAttribute('download')) reveal(link.hash, false);
  }
  followHash();
  profile?.addEventListener('click', followLink, true);
  window.addEventListener('hashchange', followHash);
  return () => {
    profile?.removeEventListener('click', followLink, true);
    window.removeEventListener('hashchange', followHash);
  };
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

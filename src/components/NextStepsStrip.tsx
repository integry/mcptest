import { Link, useLocation } from 'react-router-dom';
import React from 'react';
import { trackEvent } from '../utils/analytics';
import { completeNextStep, dismissHint } from '../utils/nextStepsProgress';
import { useOnboardingProgress } from '../hooks/useOnboardingProgress';
import { SHARE_REPORT_EXPLANATION } from '../content/reportSharingCopy';

const legacyDismissalKey = 'mcptest-next-steps-dismissed';
const legacyDismissed = () => {
  try { return localStorage.getItem(legacyDismissalKey) === 'true'; } catch { return false; }
};

/** A single optional suggestion after a live successful tool call, not a workflow gate. */
export default function NextStepsStrip({ endpoint, reportHref }: { endpoint: string; reportHref: string }) {
  const { pathname } = useLocation();
  const onboarding = useOnboardingProgress();
  if (legacyDismissed() || !onboarding.isActive('share-report') || pathname.startsWith('/call/')) return null;

  const click = (step: 'report' | 'badge' | 'watch' | 'ci') => {
    trackEvent('next_steps_click', { step });
    if (step === 'watch' || step === 'ci') completeNextStep(step);
  };
  return (
    <aside className="onboarding-hint onboarding-hint--share" aria-label="Optional release checks">
      <div className="onboarding-hint-text">
        <p className="onboarding-hint-title">Optional: check release readiness</p>
        <p>{SHARE_REPORT_EXPLANATION}</p>
        <Link className="btn btn-sm btn-outline-secondary" to={reportHref} onClick={() => click('report')}>
          Run readiness report
        </Link>
        <details className="onboarding-more-options">
          <summary>More options</summary>
          <ul className="next-steps-list list-unstyled mb-0">
            <li><Link to={`${reportHref}#report-badge-embed-title`} onClick={() => click('badge')}>Publish and embed the badge</Link></li>
            <li><Link to={`/tools/breaking-changes?endpoint=${encodeURIComponent(endpoint)}`} onClick={() => click('watch')}>Watch weekly for breaking changes</Link></li>
            <li><Link to="/ci" reloadDocument onClick={() => click('ci')}>Add the GitHub Action to CI</Link></li>
          </ul>
        </details>
      </div>
      <button type="button" className="btn btn-sm btn-ghost" aria-label="Dismiss optional release checks"
        onClick={(event) => {
          // A disappearing focused control should leave the visitor on the result.
          event.currentTarget.closest<HTMLElement>('.result-region')?.focus({ preventScroll: true });
          try { localStorage.setItem(legacyDismissalKey, 'true'); } catch { /* Canonical hint storage has an in-memory fallback. */ }
          dismissHint('share-report');
          trackEvent('next_steps_dismiss');
        }}>
        Dismiss
      </button>
    </aside>
  );
}

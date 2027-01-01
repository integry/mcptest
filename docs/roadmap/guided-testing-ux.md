# Guided MCP testing and release readiness

Goal: make first-time MCP testing effortless and expert diagnosis actionable, while presenting precise evidence. Improve the existing live-site journey, not a second tester.

## Stacked increments
1. Reconcile report verdict and coverage/score presentation. Group repeated compatibility evidence, show what was tested versus unknown or not supported, and connect users to the exact safe optional observation needed, without silently running more traffic.
2. Simplify the successful first-call workflow: one contextual next action with expandable CI/watch/badge options, clear dismissal and keyboard focus; responsive/accessible browser workflows, no duplicate call-to-action panels.
3. Strengthen guided troubleshoot paths and examples: actionable OAuth/CORS/transport remedies, owned safe fixture tutorials, links from lessons to testing. Coordinate article figure work with existing PR #656 and modern fixture coverage #868/#873.
4. Evaluate report sharing, developer onboarding and navigation for repeated testing. Add measurable validation of happy-path and error-state completion instead of arbitrary visual churn.

## Acceptance and boundaries
- Keep unknowns and optional features distinct from failures; never infer protocol conformance from one handshake/score. Do not change tested semantics just to improve appearance or auto-run extra traffic.
- Follow existing visual conventions (no tiny uppercase micro-labels), responsive layout, progressive disclosure and keyboard/accessibility checks. Maintain first-paint/performance budgets.
- Use owned loopback fixtures, no credential prompts or destructive live calls. Each child passes exact-head separate Astra and Opus review and required CI; epic draft until integrated.

## Observed evidence
The built-in echo preset already connects and works. In a real walkthrough the report history showed Score: 100% alongside Review before shipping; five client rows repeated unknown session behavior and a generic suggestion, while the actual resilience observation control was elsewhere. After a successful call, duplicate dismissible panels competed with the result. Those are opportunities to simplify, not rewrite existing strengths.

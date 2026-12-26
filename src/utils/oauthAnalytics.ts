import { trackEvent, type OAuthFlowStage } from './analytics';
import { getOAuthProviderPolicy } from './oauthProviderPolicy';

/** OAuth views/connections load this helper with the provider policy. Keep it
 * out of the analytics module used by every prerendered page, and preserve
 * synchronous event dispatch and the existing provider-ID privacy boundary. */
export const trackOAuthFlow = (stage: OAuthFlowStage, serverUrl?: string): void => {
  const providerPolicyId = serverUrl ? getOAuthProviderPolicy(serverUrl)?.id : undefined;
  trackEvent('oauth_flow', providerPolicyId ? { stage, provider_policy_id: providerPolicyId } : { stage });
};

import type { LearnArticleEntry } from './learnRegistry';

// Keep the five original track fragments stable. The reading order, search,
// article neighbors and feeds still use the authors' original tracks.
const topics = {
  understand: ['MCP basics', 'bi-lightbulb'],
  use: ['Client setup', 'bi-plug'],
  build: ['Build servers', 'bi-code-slash'],
  tools: ['Tool contracts', 'bi-braces'],
  testing: ['Testing & CI', 'bi-terminal'],
  deploy: ['Deployment', 'bi-cloud-upload'],
  auth: ['Authentication', 'bi-key'],
  troubleshoot: ['Troubleshooting', 'bi-wrench-adjustable'],
  reference: ['Protocol reference', 'bi-journal-code'],
  compare: ['Compare tools', 'bi-layout-split'],
} as const;

type Topic = keyof typeof topics;

function topicFor({ slug, track, category }: LearnArticleEntry): Topic {
  if (
    category === 'Troubleshooting' || slug.startsWith('mcp-error-') ||
    slug === 'mcp-406-not-acceptable-415-and-405' || slug === 'mcp-session-not-found-after-deploy' ||
    slug === 'mcp-oauth-protected-resource-mismatch' || slug === 'mcp-bot-protection-blocking-clients'
  ) return 'troubleshoot';
  if (category === 'Authorization') return 'auth';
  if (category === 'Use cases') return 'understand';
  if (track === 'build') {
    if (category === 'Tool contracts') return 'tools';
    if (category === 'Testing') return 'testing';
    if (category === 'Deployment' || category === 'Discovery') return 'deploy';
  }
  return track;
}

export function groupGuides(articles: readonly LearnArticleEntry[]) {
  return (Object.keys(topics) as Topic[]).map(id => ({
    id,
    label: topics[id][0],
    icon: topics[id][1],
    items: articles.filter(article => topicFor(article) === id),
  })).filter(group => group.items.length > 0);
}

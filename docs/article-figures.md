# Article figures

Learn articles can carry editorial WebP illustrations or precise inline SVG
diagrams. Use an illustration when a concrete image makes the topic easier
to grasp. Reserve screenshots for articles that discuss an interface, and
keep the article's technical explanation in readable text. This note covers the syntax, the SVG contract, the style and
the backlog of articles that still need a figure. `src/content/figures.ts`
holds the rules and `src/content/figures.test.tsx` and the build enforce them.

## Adding an inline SVG

1. Save the SVG as `src/content/figures/<article-slug>/<name>.svg`. The
   directory is the slug of the one article that uses it; `<name>` is
   lowercase kebab-case.
2. Place it in the article on a line of its own, with a blank line before and
   after:

   ```markdown
   ![Alt text that says what the figure shows](../figures/<article-slug>/<name>.svg "One-sentence caption.")
   ```

   - The alt text is the figure's accessible name and replaces the figure in
     the raw `.md` export, so it must describe the content, not the picture
     type alone.
   - The caption is required and is shown under the figure.
   - Put the figure next to the section it explains. Do not remove the text
     it illustrates.
3. Run `npx vitest run src/content/figures.test.tsx` and look at the article
   in both themes, at desktop and phone width.

Articles take no other images. A figure file that no article places fails the
build, as does a placed figure with no file.

## Editorial illustrations

- Save single-frame lossy WebP at 1200×700 and a tightly composed 640×360
  `<name>-compact.webp` version for phones, each at most 160 KiB, under
  `public/article-images/<article-slug>/<name>.webp`.
- Use the existing Markdown syntax with `.webp` instead of `.svg`:
  `![Describe what is pictured](../figures/<article-slug>/<name>.webp "Explain its connection to the guide.")`.
- Show one subject or workflow per image. Keep commands and guidance readers need to copy in the prose. Alt text
  describes the workflow; the caption connects it to the article.
- Workflow art should explain something that prose or a card cannot: request
  direction, elapsed time, branching, trust boundaries, or shared state. Use
  original artwork and keep labels short. Check every arrow and end state
  against the guide, then inspect the exported images at both desktop and
  phone widths. Do not rasterize HTML cards or copy guide text into the art.

For workflow art, label what begins the flow, what makes each branch distinct,
and what the reader receives at the end. Use short, editable labels in the
shared raster annotation map in `src/content/figures.ts`.
Set separate percentage coordinates for the wide and compact compositions.
Leave visible clearance between labels and arrows, outlines, dividing rules,
and neighboring labels. At narrow widths, shorten the label or adjust the
diagram rather than moving its label so far that it appears to name a different
node. Use the same facts in the alt text or caption so they are available
without CSS or images.
Already clear labels and brand marks in the illustration do not need duplicates.
Use lettering in the artwork only where its composition calls for it; export it
at a readable size in both versions and include the labeled relationships in the
alt text. The figure test tracks which art has its own lettering.
These annotations render in the article, not in GitHub’s raw WebP preview;
review the rendered article at a phone and desktop width with the caption hidden.

## SVG contract

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 320">
  <rect class="fig-box" x="20" y="12" width="100" height="40" rx="2"/>
  <text class="fig-title" x="70" y="36.5" text-anchor="middle">MCP client</text>
  <path class="fig-line" d="M120 32H233"/>
  <path class="fig-head" d="M240 32l-8 -4v8z"/>
</svg>
```

- The root takes only `xmlns` and `viewBox="0 0 <width> <height>"`, in whole
  numbers, at most 720 wide.
- Only static shapes and text: `rect`, `path`, `line`, `circle`, `ellipse`,
  `polygon`, `polyline`, `text`, `tspan`, `g`. No `style`, `script`, `use`,
  `image`, links, ids, markers, gradients, filters or animation.
- Every shape and every `<text>` has a `fig-*` class. Colours, fonts and
  stroke styles come only from those classes: no `style`, `fill`, `stroke`,
  `font-*`, `color` or `opacity` attributes and no colour values. `fill="none"`
  and `stroke="none"` are the one exception.
- Draw arrowheads as small filled paths (`fig-head`), as in the example.

| Class | Use |
|---|---|
| `fig-box` | Neutral box: an actor, a component, a step |
| `fig-box-accent` | The one box the figure is about |
| `fig-line` | Connector or arrow shaft |
| `fig-line-accent` | The path the figure is about |
| `fig-line-danger` | A failure path |
| `fig-dashed` | Added to a line: a response or an optional path |
| `fig-guide` | Lifeline or other faint guide |
| `fig-rule` | Hairline separating rows or groups |
| `fig-head`, `fig-head-accent`, `fig-head-danger` | Arrowhead matching its line |
| `fig-dot`, `fig-dot-accent` | Point marker on a line |
| `fig-label` | Label in Inter, 13px |
| `fig-title` | Label in Inter semibold: actor and box names |
| `fig-mono` | Protocol fact in JetBrains Mono, 11.5px |
| `fig-muted`, `fig-accent-text`, `fig-danger-text` | Added to a text class to change its colour |

The classes are defined in `src/components/learn/ReadingLayout.css`. A new
class needs an entry in `FIGURE_CLASSES` (`src/content/figures.ts`), a rule in
that stylesheet using tokens only, and a row here.

## Style

Figures follow [the design language](design-language.md).

- **One accent.** The teal-green accent marks only the path or element the
  figure is about. Everything else is neutral. Danger colours are for a
  failure path only.
- **Mono for protocol facts.** URLs, methods, headers, field names, status
  codes, tool names and versions use `fig-mono`. Everything else uses
  `fig-label` or `fig-title`.
- **Square and flat.** `rx="2"` on boxes, hairline strokes, no decoration,
  icons or emoji.
- **Text stays out of the drawing.** Put labels beside the shapes or in a
  label column, not across lines. In a sequence diagram, label each step in
  the left column and keep the lifeline area for arrows, as in
  `oauth-for-mcp-explained/authorization-sequence.svg`.
- **Readable on a phone.** Prefer compact SVGs up to 400px wide. Wider
  diagrams scroll inside a keyboard-focusable canvas on narrow screens. Keep to about 8 boxes or
  10 messages. A larger figure is two figures, or too detailed.
- **Only what the article says.** Labels use the article's terms. Do not add
  steps, names or values the article and its `sourceLinks` do not have.

## Editorial coverage

This collection illustrates setup, testing, release decisions and failure modes.
The table tracks the original editorial backlog; mark new figures as they land.

| Article | Figure | Status |
|---|---|---|
| `oauth-for-mcp-explained` | Sequence: the seven authorization steps | Done |
| `mcp-explained-for-everyone` | Structure: app, client and server |  Illustrated |
| `what-is-mcp` | Structure: host, client, server and what they exchange |  Illustrated |
| `remote-vs-local` | Structure: stdio next to Streamable HTTP |  Illustrated |
| `mcp-vs-api-vs-function-calling` | Structure: where each one sits between model and service |  Illustrated |
| `troubleshooting` | Decision tree: from symptom to the guide that fixes it |  Illustrated |
| `remote-mcp-server-401-unauthorized` | Sequence: challenge, discovery and retry, with the failure points |  Illustrated |
| `mcp-cors-headers-for-browser-clients` | Sequence: preflight and the actual request |  Illustrated |
| `mcp-session-not-found-after-deploy` | Sequence: a session id reaching an instance that does not have it |  Illustrated |
| `mcp-long-running-tools` | Compare native Tasks and the portable job/status pattern | Illustrated |
| `mcp-406-not-acceptable-415-and-405` | Decision tree: which header or method produces each status |  Illustrated |
| `should-you-build-mcp-server` | Decision tree: build, wrap an API, or neither |  Illustrated |
| `mcp-server-authentication-patterns` | Decision tree: choosing an authentication pattern |  Illustrated |
| `mcp-server-connected-but-no-tools` | Decision tree: why a connected server lists no tools |  Illustrated |
| `convert-local-stdio-mcp-server-to-remote` | Structure: before and after the conversion |  Illustrated |
| `mcp-bot-protection-blocking-clients` | Sequence: a client request stopped at the bot-protection layer | |
| `mcp-oauth-2-1-reference` | Request path: the challenge, protected resource and issuer documents | Illustrated |
| `mcp-protocol-timeline` | Timeline: protocol revisions | |
| `mcp-protocol-versions-explained` | Sequence: version negotiation |  Illustrated |
| `mcp-tool-errors-agents-can-act-on` | Compare protocol and tool-result failures | Illustrated |
| `which-mcp-tool-changes-break-clients` | Decision guide: additive changes, breaks and manual review | Illustrated |
| `make-mcp-server-discoverable` | Decision guide: Server Card, AI Catalog and Registry | Illustrated |
| `how-to-vet-an-mcp-server` | Workflow: scope, limited pilot and approval decision | Illustrated |
| `remote-mcp-server-with-express` | Request path: CORS, bearer authentication and the MCP handler | Illustrated |
| `test-mcp-server-with-curl-and-postman` | Compare stateless requests and stateful initialization | Illustrated |

| `connect-remote-mcp-server` | OAuth: challenge, consent and authenticated retry | Illustrated |
| `remote-vs-local` | Side-by-side 2025 and 2026 HTTP lifecycles | Illustrated |
| `mcp-vs-api-vs-function-calling` | One server shared by several hosts | Illustrated |
| `deploy-remote-mcp-server` | The request path from public edge to handler | Illustrated |
| `mcp-session-not-found-after-deploy` | Stateless placement versus sticky routing | Illustrated |
| `mcp-error-connection-closed` | Local process evidence versus remote HTTP evidence | Illustrated |
| `mcp-error-request-timed-out` | Three handler outcomes against one client deadline | Illustrated |
| `designing-production-mcp-server` | Two workers using the same workflow store | Illustrated |
| `mcp-tool-output-schemas-and-structured-content` | One result, separate destinations for text and structured data | Illustrated |
| `mcp-tool-annotations-and-client-retries` | A lost reply after a read versus a committed write | Illustrated |
| `mcp-long-running-tools` | Fixed deadline versus refreshable idle timer | Illustrated |

Not planned: the client connection guides (`connect-mcp-server-to-*`,
`add-remote-mcp-server-to-claude`), which need screenshots of signed-in
clients. Illustrate short error articles when the comparison is more useful than the text alone.

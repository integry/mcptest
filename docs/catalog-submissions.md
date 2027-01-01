# Submitting a server to the catalog

The public catalog at `/catalog` and the pages under `/servers/<id>` are built from `src/data/serverCatalog.json`. There are two ways to add your remote MCP server:

1. **Submit it from the app** at [mcptest.io/submit](https://mcptest.io/submit). You need no GitHub account and no local checkout. This is the recommended path.
2. **Open a pull request yourself.** This path is described under [Manual pull request](#manual-pull-request) and suits listings that need fields the form does not offer, such as `requiredHeaders`, `alternativeEndpoints` or an `oauthRegistration` block.

Both paths end in a pull request that a maintainer reviews and merges, so the catalog stays reviewable as code. The [eligibility rules](#eligibility) apply to both.

## Submit from the app

### What you do

1. Open [mcptest.io/submit](https://mcptest.io/submit), or choose **Submit a server** at the bottom of the sidebar. If the playground is connected to a server, its endpoint is already filled in.
2. Choose **Check endpoint**. Your browser probes the endpoint with the same transport negotiation the playground uses. If the browser cannot read the response because of CORS, the check is repeated through the mcptest CORS proxy. The result shows:
   - whether the endpoint is reachable;
   - the transport (Streamable HTTP or legacy SSE) and the negotiated protocol version;
   - the authentication challenge, if any: OAuth (protected resource metadata), bearer token, or an unspecified 401;
   - whether the browser can read the server directly or needs the proxy (browser CORS);
   - the number of tools listed without credentials.

   **Submit for review** stays disabled until the check has run on the current URL and the endpoint either completed an MCP handshake or answered with an authentication challenge. If you edit the URL, run the check again.
3. Fill in the display name, a one or two sentence description, the category, and the homepage URL. Choose a logo statement:
   - **No logo**: a monogram is generated.
   - **From the publisher's official brand asset page** or **From Simple Icons**: also give the logo URL. For Simple Icons, link the icon in a pinned release, for example `https://github.com/simple-icons/simple-icons/blob/16.35.0/icons/<slug>.svg`.
4. Optionally leave a contact email so a maintainer can reach you. It is never written to the catalog, stored by mcptest.io, or returned by the API. It is passed to the workflow and appears in the pull request description, which is public on GitHub.
5. Confirm that you are authorized to list the server, and choose **Submit for review**. If the deployment has a human check (Cloudflare Turnstile), complete it first.

The page then shows a submission id and the proposed catalog id. The check result is attached to the submission as evidence.

### What happens next

1. The Worker route `POST /api/catalog/submissions` validates the submission against the [JSON Schema](../public/schemas/catalog-submission/v1.schema.json) (published at `https://mcptest.io/schemas/catalog-submission/v1.schema.json`). It also rejects:
   - URLs that are not HTTPS, or that contain credentials, a query string or a fragment;
   - IP literals, single-label hosts and private or reserved names such as `localhost`, `*.local`, `*.internal` or `*.home.arpa`;
   - endpoints that the catalog already lists. The URL is normalized before the comparison (lowercase host, no `www.`, no trailing slash, and no final `/mcp` or `/sse`);
   - more than 10 submissions per client address, or more than 5 per endpoint host name (on any port), in 24 hours.
2. The Worker triggers the `catalog-submission` [`repository_dispatch`](https://docs.github.com/en/rest/repos/repos#create-a-repository-dispatch-event) event with the submission as the payload.
3. The [`Catalog submission`](../.github/workflows/catalog-submission.yml) workflow runs `npm ci` on Node 24, then:
   1. `scripts/apply-catalog-submission.ts` (through `npm run apply-catalog-submission -- apply`) re-validates the payload with the same schema and appends the entry to `serverCatalog.json`. The id is derived from the endpoint host (`https://mcp.acme.dev/mcp` becomes `acme`, with `-2` appended if `acme` is taken). The entry gets `listingSource: { "kind": "community-submission" }` and transport and auth taken from the browser evidence. A licensed logo is downloaded to `public/server-logos/<id>.svg` or `.png` with its license note. Redirects are followed by hand, at most 3, and every hop must pass the same HTTPS and public-host rules as the submitted URL before it is requested. A logo that cannot be downloaded or fails the asset rules, or a submission without one, gets a generated monogram (`generated-fallback`). Catalog tests derive membership from the seed; ordinary submissions do not require an expected-count update.
   2. `npm run validate-catalog -- --only <id>` probes the new server from the runner and merges its result into `catalogValidation.json` and `catalogCapabilities.json`. The command fails unless the server is `online`.
   3. `npm run validate-catalog-assets` checks the logo and provenance fields.
   4. The `report` step aligns the entry's transport and auth type with what the runner observed and writes the pull request body. The body contains the submitter's description, the browser-side evidence, the runner-side validation result with its log, the contact email, and a checklist for the maintainer.
   5. A pull request is opened from the branch `submissions/<submission id>` with the label `catalog-submission`. The submission id is the UUID the Worker returns, so every accepted submission gets its own branch and pull request. If either runner check failed, the pull request is opened as a **draft** that shows the failure.

Usually the pull request appears a few minutes after you submit. Two submissions that derive the same catalog id (for example `https://mcp.acme.dev/tenant-a` and `https://mcp.acme.dev/tenant-b`, both `acme` while neither is merged) open two separate pull requests. They conflict with each other, so rename the id in one of them before merging both.

### Reviewing a submission pull request

Work through the checklist in the pull request body. In particular:

- The browser evidence was produced on the submitter's machine and is only a hint. The runner result is authoritative. Do not merge a draft whose runner validation failed; ask the submitter to fix the endpoint, or close the pull request.
- Check that the endpoint belongs to the named publisher and that the homepage documents it. If the publisher runs the listing, change `listingSource` to `{ "kind": "publisher", "url": "<official docs URL>" }`.
- Edit the description, tags, id or category on the branch if needed. If you rename the id, rename the logo file and update `catalogValidation.json` and `catalogCapabilities.json` as well.
- For OAuth servers, add an `oauthRegistration` block when the registration requirements are known.
- Pull requests created with the workflow's `GITHUB_TOKEN` do not trigger the `CI` workflow. Close and reopen the pull request, or push a commit to the branch, to run CI before you merge.

### Configuration for maintainers

The submission route runs in the state Worker (`cloudflare-worker/src/submissions.js`), which is also mounted at `mcptest.io/api/catalog/submissions`, so the form posts to the same origin.

| Setting | Where | Required | Purpose |
| --- | --- | --- | --- |
| `GITHUB_DISPATCH_TOKEN` | Worker secret | Yes | A fine-grained personal access token limited to `integry/mcptest` with **Contents: Read and write**, which `POST /repos/{owner}/{repo}/dispatches` requires. A classic token needs the `public_repo` scope. Without it the route answers `503 submissions_not_configured`. |
| `TURNSTILE_SECRET` | Worker secret | No | Enables the human check. When it is set, every submission must carry a valid Turnstile token, verified with `siteverify`. When it is not set, the check is skipped. |
| `VITE_TURNSTILE_SITE_KEY` | App build environment | With `TURNSTILE_SECRET` | The site key of the same Turnstile widget. The form renders the widget only when this is set. Set both or neither. |
| `GITHUB_DISPATCH_REPOSITORY` | Worker var (`wrangler.toml`) | No | Repository that receives the dispatch. Defaults to `integry/mcptest`. |
| `SUBMISSION_RATE_LIMITER` | Durable Object binding (`wrangler.toml`) | Yes | Per-address and per-host counters. Created by the `v2` migration on the next deploy. Only timestamps are stored, under a SHA-256 hash of the client address or the endpoint host. |
| `VITE_CATALOG_SUBMISSION_URL` | App build environment | No | Overrides the same-origin `/api/catalog/submissions`, for example during local development against a deployed Worker. |

```bash
cd cloudflare-worker
npx wrangler secret put GITHUB_DISPATCH_TOKEN
npx wrangler secret put TURNSTILE_SECRET   # optional
npx wrangler deploy
```

The workflow itself uses only the repository's `GITHUB_TOKEN`, with `contents: write` and `pull-requests: write`. The repository setting **Allow GitHub Actions to create and approve pull requests** must be enabled, as it is for the revalidation workflow.

To run the workflow without the app, send the dispatch yourself:

```bash
jq '{event_type: "catalog-submission", client_payload: .}' scripts/fixtures/catalog-submission/payload.json \
  | gh api repos/integry/mcptest/dispatches --input -
```

To run its steps locally on a scratch copy of the repository:

```bash
npm run apply-catalog-submission -- apply --payload scripts/fixtures/catalog-submission/payload.json --state /tmp/state.json
npm run validate-catalog -- --only acme-weather
npm run validate-catalog-assets
npm run apply-catalog-submission -- report --payload scripts/fixtures/catalog-submission/payload.json \
  --state /tmp/state.json --validation-outcome failure --assets-outcome success --output /tmp/pr-body.md
```

## Manual pull request

To list a server by hand, open a pull request against `master` that changes the files listed below.

## Eligibility

- The server must be reachable over HTTPS using Streamable HTTP or legacy SSE. Servers that only run locally over stdio are not listed.
- The endpoint must appear in the publisher's official documentation, official GitHub repository, or the official MCP Registry. The pull request must link to that page.
- Endpoints with per-user or per-tenant placeholders (for example `https://<your-subdomain>.example.com/mcp`) are not listed unless the publisher also documents a fixed shared endpoint.
- One entry per endpoint. Regional or credential-specific variants of the same server go in `alternativeEndpoints`, not in separate entries.

## What to change

1. **`src/data/serverCatalog.json`**: append one object. Follow the existing entries and the `CatalogServerSeed` type in `src/types/catalog.ts`. The required fields are:
   - `id`: a lowercase kebab-case slug. It is used in `/servers/<id>` and as the logo filename.
   - `name`, `url`, `category`, `tags`, `transport` (`streamable-http` or `legacy-sse`).
   - `description`: one or two factual sentences for a developer deciding whether to connect. Say what data or actions the server exposes and what authentication it needs. Do not use marketing copy.
   - `listingSource`: `{ "kind": "publisher", "url": "<official docs URL>" }`. Use `mcp-registry` together with `registryUrl`, `registryName`, and `registryVersion` when the official MCP Registry is the source. Use `community` only for listings that the publisher does not run. `community-submission` is set by the in-app submission workflow; do not use it by hand.
   - `directoryListings` (optional): one object per client connector directory that lists the server, `{ "directory": "claude" | "chatgpt", "id": "<the directory's own id>", "url": "<HTTPS page of the entry>" }`. Use the directory's public page as `url` when entries have no page of their own. Record it on any entry, whatever its `listingSource.kind`; directory imports match on `directory` plus `id`, not on the endpoint URL.
   - `relevance` (optional): an integer from 0 to 100 for how widely used the server is. The default catalog order lists higher scores first; entries without a score count as 0 and stay in file order. Base it on public popularity evidence such as a directory's ranking, not on preference, and keep scores comparable across entries.
   - Use `listingSource.kind` `client-directory` only when a directory lists the server and no publisher documentation covers the endpoint. Its `url` must be the `url` of one of the `directoryListings`. When publisher documentation exists, use `publisher` and still record `directoryListings`. If the only working endpoint is client-specific (for example a `/claude/` or `/anthropic` path), keep it and say so in `caveats`.
   - `requiresOAuth` and `authType` (`none`, `oauth`, `bearer-token`, `api-token`, `api-key`). Record what validation observes, not only what the docs say.
   - For OAuth servers, an `oauthRegistration` block. Use `"mode": "unknown"` with `evidenceUrl` and `reviewedAt` unless you have tested the registration flow against hosted mcptest.
   - Optional fields: `requiredHeaders` (header templates with exactly one `<PLACEHOLDER>` and never a real credential), `alternativeAuthTypes`, `alternativeEndpoints`, `exactEndpointOnly` (set this when the documented URL is an origin root or a non-standard path that must not be rewritten to `/mcp` or `/sse`), `caveats`, `homepageUrl`, and `sourceUrl`.
   - Use an existing category where one fits. Propose a new category only when several servers need it.
2. **`public/server-logos/<id>.svg` or `.png`**: the logo file. See the logo rules below.
3. **`src/data/catalogValidation.json`** and **`src/data/catalogCapabilities.json`**: regenerate these with `npm run validate-catalog`. Do not edit them by hand. The same command rewrites `src/data/workerCatalogCapabilities.json`, the slim copy of the capabilities the Cloudflare worker bundles (names, counts and timestamps only). After any other change to `catalogCapabilities.json`, run `npm run generate-worker-capabilities`; a worker test fails while the two differ.

Catalog tests in **`src/utils/catalogUtils.test.ts`** derive expected membership from the seed. No exact catalog-size update is needed for a submission. A separate size guard only checks a lower bound: it fails if the catalog shrinks more than 10% below a reviewed baseline of 297 entries, to catch accidental truncation. Growth is never capped, so ordinary submissions do not need to touch it; if a deliberate bulk removal goes below that bound, review the removals and update the baseline in the same PR.

## Validation

Run these commands locally before you open the pull request:

```bash
npm run validate-catalog         # probes every endpoint and rewrites the validation and capability snapshots
                                 # (add -- --only <id> to probe one server and keep every other stored result)
npm run validate-catalog-assets  # checks logo files and provenance fields
npm test
npm run typecheck
npm run build                    # also generates the static /servers/<id> pages and the sitemap
```

`npm run validate-catalog` performs a real MCP handshake against the exact `url` first. Unless `exactEndpointOnly` is set, it then tries the conventional `/mcp` and `/sse` variants. For each server it records reachability, transport, protocol era and version, and the observed authentication requirement, including OAuth protected-resource metadata. For servers that complete an unauthenticated handshake, it also stores a capability snapshot (tools, resources, and prompts).

An entry is accepted only if validation reports it `online`. A server that answers with an authentication challenge counts as online. Any other failure, such as a network error, a protocol error, an unexpected response, or an intermittent session error, blocks the entry until the publisher fixes it.

`npm run import-catalog-capabilities -- --server <id> --report <public-report.json>` imports a capability inventory from a public mcptest report. Use it when the server requires authentication and you want to publish an authenticated tool list.

## Scheduled revalidation

The evidence in `src/data/catalogValidation.json` and `src/data/catalogCapabilities.json` is refreshed by the [`Catalog revalidation`](../.github/workflows/catalog-revalidation.yml) GitHub Actions workflow. Server pages and the `/badge/server/<id>.svg` badges show the timestamps from these files.

**How often.** The workflow runs every Monday at 06:17 UTC. It runs only on that schedule and on manual dispatch. Pull requests and pushes never trigger it.

**What it does.** On Node 24 it runs `npm ci`, then:

1. `npm run validate-catalog` probes every live endpoint. Each request times out after 12 seconds, and each server gets at most 120 seconds for all its probes. A server that runs out of time is recorded as `offline` with `errorCode: "timeout"`. Responses that are not the MCP server failing are named with `responseClass` (the same classifier as the playground, `src/utils/responseClassification.ts`): a CDN or WAF challenge is `unknown` with `responseClass: "bot-protection"` and `errorCode: "bot_protection"`, a `429` is `unknown` with `"rate-limited"` and `errorCode: "rate_limited"`, and a `402` (including x402) stays `online` with `responseClass: "payment-required"` and gets the "payment required" badge instead of a broken one. A `403` from bot protection does not count as an authentication challenge; a `403` with `WWW-Authenticate` does.
2. `npm run import-catalog-capabilities -- --all` checks every stored capability snapshot against the canonical schema, including authenticated inventories that were imported from public reports, and drops snapshots for servers that are no longer in the catalog.
3. `npm run validate-catalog-assets` checks the logos and provenance fields.
4. `npm run summarize-catalog-diff` compares the files before and after the run and writes the pull request body.
5. If either evidence file changed (including refreshed timestamps), the workflow opens a pull request from the `bot/catalog-revalidation` branch, or force-updates the one that is already open. If the evidence now matches `master` again, it closes the open bot pull request and deletes the branch.

The job times out after 30 minutes. A concurrency group ensures that two runs never overlap. A failure in any step, including a validator crash, fails the run, and GitHub reports it in the Actions tab. The job's token can only write repository contents and pull requests.

The output is deterministic. Fields are written in a fixed order, and servers keep their catalog order. Every server probed in the run gets a fresh `checkedAt`, and every capability snapshot the validator observed gets a fresh `observedAt`, so both always record when the evidence was last confirmed. Imported authenticated inventories that the validator cannot observe keep their own `observedAt`. Because of the refreshed timestamps, a run normally produces a pull request even when nothing else changed; the summary then reports no observable change, and merging it only refreshes the timestamps shown on server pages and badges.

**Run it manually.** Go to **Actions → Catalog revalidation → Run workflow** and choose `master`, or use the CLI:

```bash
gh workflow run catalog-revalidation.yml --ref master
gh run watch "$(gh run list --workflow catalog-revalidation.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

To run the same steps locally without opening a pull request:

```bash
cp src/data/catalogValidation.json /tmp/before-validation.json
cp src/data/catalogCapabilities.json /tmp/before-capabilities.json
npm run validate-catalog
npm run import-catalog-capabilities -- --all
npm run validate-catalog-assets
npm run summarize-catalog-diff -- \
  --before-validation /tmp/before-validation.json --after-validation src/data/catalogValidation.json \
  --before-capabilities /tmp/before-capabilities.json --after-capabilities src/data/catalogCapabilities.json \
  --catalog src/data/serverCatalog.json
```

With [`act`](https://github.com/nektos/act), `act workflow_dispatch -W .github/workflows/catalog-revalidation.yml -s GITHUB_TOKEN="$(gh auth token)"` runs the whole job, and the last step opens a real pull request. Add `--container-architecture linux/amd64` on Apple silicon.

**Review the bot pull request.**

1. Read the summary table and its sections. They list servers that went online or offline (with the error code), protocol version or era changes, transport changes, authentication changes (auth type and authorization servers), tool count changes with the names of added and removed tools, and other capability changes (for example a tool, resource or prompt section that became unavailable) with the fields that changed. Timestamp-only changes count as no observable change. Protocol, transport and auth changes are listed only for servers that were online in both runs, because a status change already explains the rest.
2. For each server that went offline, check whether it is a transient failure, such as a `timeout`, or a real outage. Re-run the workflow or run `npm run validate-catalog` locally to confirm. A server that stays offline for several runs needs a catalog change in a separate pull request: an updated `url`, a caveat, or removal.
3. If a server's observed authentication no longer matches the `authType` declared in `serverCatalog.json`, update the seed in a separate pull request.
4. The diff should touch only the two evidence files. Then merge. If the evidence looks wrong, close the pull request; the next run opens a new one.

Pull requests created with the workflow's `GITHUB_TOKEN` do not trigger the `CI` workflow. To run CI on the bot pull request, close and reopen it, or push an empty commit to `bot/catalog-revalidation`.

## Logo requirements

Each entry needs a local logo file, a provenance record, and a license note. `npm run validate-catalog-assets` enforces the following:

- The file lives in `public/server-logos/`, is named `<id>.svg` or `<id>.png`, and is under 256 KB. SVGs must have a `viewBox` and must not contain scripts, event handlers, external references, or embedded data URLs. Internal references such as `mask="url(#id)"`, `fill="url(#id)"` or `href="#id"` must point to an element that exists in the file. PNGs must be square, 128–512 px, and transparent.
- `logoSourceKind` is one of:
  - `official-brand`: from the publisher's brand or press-kit page.
  - `official-site`: an icon served from the publisher's own site.
  - `publisher-repository`: from the publisher's official source repository.
  - `simple-icons`: from [Simple Icons](https://github.com/simple-icons/simple-icons). Pin the release tag in the URL (for example `.../blob/16.35.0/icons/<slug>.svg`, with no leading `v`).
  - `generated-fallback`: a locally generated monogram. Leave out `logoSourceUrl`, and say in the note that the monogram is generated and is not an official mark.
- Every logo except a generated fallback needs `logoSourceUrl` (HTTPS). Every logo needs `logoRetrievedAt` (`YYYY-MM-DD`).
- `logoLicenseNote` states where the mark came from and that trademark rights stay with the owner. Example: `"Acme mark from Simple Icons version 16.35.0; trademark rights remain with Acme."`
- Prefer the publisher's official brand assets. If no clearly licensed mark exists, use a generated monogram. Do not copy images from arbitrary third-party sites.

## Review checklist

- [ ] The endpoint is linked from official publisher documentation.
- [ ] `npm run validate-catalog` reports the server `online`, and the declared `authType` matches what it observed.
- [ ] The description is factual and names the authentication method.
- [ ] The logo provenance and license note are complete.
- [ ] `npm test`, `npm run typecheck`, `npm run validate-catalog-assets`, and `npm run build` pass.

## Batch 19 import

GitHub issue [#755](https://github.com/integry/mcptest/issues/755) tracks this import under TODO `ff14e799-4a20-42ec-9345-51b2c726d117`. The catalog grew from 856 to 888 entries after matching the new records against the existing catalog.

The validator reached all 32 primary URLs. It stored anonymous, partial tool inventories for Community Funding NZ (eight tools), Mintlify Search (three), Spotify Confidence Docs (six) and Synthflow Docs (one). The other 28 primary URLs returned OAuth challenges. Retell's direct anonymous initialization and the validator's OAuth challenge are both recorded in the app entry's caveat.

The 38 supplied relevance updates were applied, and the 23 previously unscored records still have no score. Spotify Confidence Flags and the Synthflow account server are queued outside this batch. Make's `/v2` endpoint is recorded as an alternative. Its `/claude` plugin attribution is pending endpoint identity evidence.

### Directory attribution follow-up

The five plugin mappings in issue #755 and the publisher-verified Exa and Firecrawl Search plugin mappings are already present. The follow-up verified the two later Claude plugin additions against Anthropic's marketplace records and the publisher manifests. It also verified Quo's ChatGPT listing against the public release, which names the legacy SSE endpoint. The existing Claude connector and publisher source remain on each record.

| Catalog entry | Verified listing | Endpoint evidence |
|---|---|---|
| `railway` | [`directoryPlugin.db04e594-b3b0-4640-8650-2836212fc16e`](https://claude.com/marketplace/plugins/railway) | [Railway plugin manifest](https://github.com/railwayapp/railway-skills/blob/950acebcef3445f3915ea0709876c3ba9c237a7f/plugins/railway/.mcp.json) declares `https://mcp.railway.com`. |
| `neon` | [`directoryPlugin.f204c8c5-e0ff-4c8d-a81d-d14ea6a4e154`](https://claude.com/marketplace/plugins/neon) | [Neon plugin manifest](https://github.com/neondatabase/agent-skills/blob/bfd013c352ed31b57a573e4f60263afc5fdd7f7a/plugins/neon-postgres/mcp.json) declares `https://mcp.neon.tech/mcp`. |
| `quo` | [`plugin_asdk_app_69e6af3297d88191b4925772c50df286`](https://chatgpt.com/plugins/plugin_asdk_app_69e6af3297d88191b4925772c50df286) | The [ChatGPT release](https://chatgpt.com/backend-anon/ps/plugins/plugin_asdk_app_69e6af3297d88191b4925772c50df286) declares `https://mcp.quo.com/sse`. The [Claude marketplace](https://claude.com/marketplace/connectors/quo) confirms the existing connector `connector.5b1d1665-4793-4a8c-98cf-909e00e97a29` at `https://mcp.quo.com/mcp`. |

**Pending reconciliation.** ProPR returned HTTP 401 for the import TODO and requires sign-in for the amendment runs linked from issue #755. The issue does not enumerate the remaining 51 Claude mappings. Public marketplace and publisher records can confirm listing identities and endpoint matches, but the amendment table is needed to establish which 51 mappings are in this batch.

### Endpoint evidence

- **Hugging Face.** The primary `https://huggingface.co/mcp` passed anonymous Streamable HTTP validation with MCP `2026-07-28`. A separate anonymous discovery session using MCP `2025-11-25` listed `hf_fs`, `hf_whoami`, `hub_repo_details`, and `hub_repo_search`. The catalog sanitizer marked the tool inventory `partial` and retained all four tools. The snapshot also retained 100 of 160 resources and recorded an empty template list and an unsupported `prompts/list` response (`-32601`). Anonymous initialization at `https://huggingface.co/mcp?login` returned HTTP 401 with a Bearer challenge pointing to `https://huggingface.co/.well-known/oauth-protected-resource/mcp?login`.
- **Quo.** The primary `https://mcp.quo.com/mcp` and the [documented legacy SSE alternative](https://mcp.openphonelabs.com/) both returned HTTP 401 without credentials. The SSE response advertised a Bearer challenge with `error="invalid_token"` and resource metadata at `https://mcp.quo.com/.well-known/oauth-protected-resource/sse`. The primary validator recorded the OAuth challenge and obtained no anonymous inventory.

## Batch 20 import

GitHub issue [#757](https://github.com/integry/mcptest/issues/757) tracks this import. The post-#756 catalog grew from 889 to 922 entries. Matching the 33 candidates first on directory and listing ID, then on normalized primary, browser, and alternative URLs, found no existing matches. The import appended 48 directory listings to the new entries and 51 Claude plugin listings to existing entries. Existing listing sources and registry and community attribution were preserved.

### Relevance snapshot

The [Claude connector index](https://claude.com/marketplace/connectors-plugins) and [plugin index](https://claude.com/marketplace/plugins) were retrieved at 22:15:11 UTC on November 24, 2026. The connector index returned 1,218 records, including 1,214 numeric popularity scores. The plugin index returned 543 records at import time. The issue recorded 542, and all 51 requested plugin IDs were available in the live index.

The [connector snapshot](catalog-batch-20-claude-snapshot.tsv) records each connector ID and score in the original array order from the connector page's embedded Next.js payload. The source HTML SHA-256 was `6688e462990f127774ff962a132ba3c6313675896370e8732a84a861906885e6`.

Sort numeric scores in descending order, preserving snapshot order for ties. For a one-based rank, compute `Math.round(100 * (1214 - rank) / 1214)`. Apply it when a catalog entry has exactly one ranked Claude listing, as in the [batch 15 review](catalog-batch-15-review-evidence.md). This reproduced all 64 changes to prior records, including the seven additions from batch 19, and matched all 33 supplied batch 20 scores. Arca moves from 32 to 37 at rank 767, and VistaPrint from 42 to 46 at rank 654. Windsor.ai retains 96 under the multiple-listing convention. The 24 unlisted, unscored entries remain unscored.

### Validation and endpoint provenance

- The repository validator reached all 33 primaries. It recorded OAuth evidence for 31 gated endpoints and a bearer challenge for Coralogix EU2, which also published OAuth metadata. Drata's saved validator result names the slashless endpoint. A separate exact initialization at the catalog's trailing-slash URL returned HTTP 401.
- LegalZoom's primary and `/mcp/v1` identified themselves as `legalzoom-default` at build `ac1cc3978d33b139badb44ae3a0af8c363fd88a0`. The canonical snapshot records four anonymously discovered tools at the primary only. The plugin route returned HTTP 401 before identifying itself. [LegalZoom manifest](https://github.com/legalzoom/claude-plugins/blob/f9fd8a0ca6e1421bc1aacb113a109663a7a6f6d8/plugins/legalzoom/.mcp.json)
- Exact initialization at all 28 Zoho regional alternatives returned HTTP 401 with protected-resource metadata. Removing the `claude-` prefix from the US hostnames changed the metadata URLs. The catalog retains the prefix and `/mcp/message` path for every region.
- Claude lists alternate routes for Crustdata, Lawve AI and Inkbox. The Crustdata Claude route advertises a separate authorization server. ChatGPT releases name the alternatives for Crustdata, Idiolect and Inkbox, and the primaries for Grain, RocketReach and Cognito Forms. The public ChatGPT releases for Sonos, Gem, LunarCrush, Mem and Circleback confirm listing membership and omit their MCP endpoint URLs.
- LogRocket's bare primary is retained. The publisher's Claude plugin requests the same route with `?toolsets=all`. [LogRocket manifest](https://github.com/logrocket/logrocket-claude-plugin/blob/2e44dbb47faf9bb54e3405a8ae2714e7c5ce9791/plugins/logrocket/.mcp.json)
- ChatGPT mappings for Webull and Funnel are pending. HYPD AI remains queued for a later batch. Crypto.com, Zillow, Lawstronaut, pg-aiguide and Tracy AI Interviewer remain deferred under the issue's inventory validation findings.

## Batch 21 import

The post-#758 catalog grew from 922 to 946 entries with 24 additions. TRES Finance is deferred to the later OAuth batch. The Retell ChatGPT app already matched the supplied directory ID and normalized endpoint. Its catalog ID is now `retell-ai-chatgpt`. The Retell SDK retains its publisher source, relevance, and separate endpoint. [Tracking issue #759](https://github.com/integry/mcptest/issues/759) · [Maintainer scope decision](https://github.com/integry/mcptest/pull/760#issuecomment-7170423694)

Publisher manifests confirm that the Mapbox plugin configures the geocoding, Documentation, and DevKit servers, and that the Sales Cloud plugin configures Salesforce Headless 360 and Slack. Each distinct endpoint carries its plugin's directory ID. Buffer's public ChatGPT release names the existing Buffer endpoint. The existing Mapbox, Slack, and Buffer records retain their publisher sources and scores. [Mapbox manifest](https://github.com/mapbox/mapbox-agent-skills/blob/84d991e36ad5ac7195796ff9e9fdc378155f470c/.mcp.json) · [Sales Cloud manifest](https://github.com/salesforce/salesforce-skills/blob/80434ffa64fad714c52bb1dc7475783306997ca7/salesforce-for-sales/.mcp.json) · [Buffer release](https://chatgpt.com/backend-anon/ps/plugins/plugin_asdk_app_6ae21da086548191a7c824ea3dd59064)

The recorded catalog validation shows all 24 additions and the reconciled Retell app online. Mapbox Documentation listed three tools anonymously. The default validator received an OAuth challenge at the Retell app. A separate anonymous session negotiated MCP 2025-06-18 as Retell 2.4.0 and listed 27 tools and six resources. Its prompt listing returned HTTP 401. Retell's protected-resource metadata names the Render endpoint, where a separate anonymous session also identified Retell 2.4.0. All 12 Sigma regional URLs returned HTTP 401 during anonymous initialization. Authenticated inventories remain unverified. [Retell protected-resource metadata](https://chatgpt-app.retellai.com/.well-known/oauth-protected-resource/mcp) · [Sigma regional endpoints](https://github.com/sigmacomputing/sigma-plugin/blob/0dfd34f1086060e7faea43adad562fb070aa04a8/README.md)

The ProPR import TODO returned HTTP 401. The public batch records identified three additional queued servers whose publisher-documented endpoints passed validation. Synthflow shares its Claude plugin with the existing documentation server. Its connector ranked 856 of 1,214 for a relevance score of 29. Spotify Confidence Flags shares its plugin with Spotify Confidence Docs. HYPD AI uses its publisher's shared OAuth endpoint and has no verified directory ID or relevance score in this import. [Issue #755](https://github.com/integry/mcptest/issues/755) · [Issue #757](https://github.com/integry/mcptest/issues/757) · [Claude connector index](https://claude.com/marketplace/connectors-plugins)

The batch 14 carry-forward evidence supplied seven more verified entries. CharGen, Hoplix, PyAI, Signal8, TenderLead, and Vokolla completed anonymous sessions using MCP 2025-11-25 and returned tool lists. The canonical snapshots record only the sections observed, with the catalog size and privacy limits applied. The default validator received OAuth challenges for these endpoints. Semgrep AppSec Platform returned HTTP 401 at its primary and read-only URLs. Vokolla's ChatGPT release names the editorial profile, recorded as an alternative. The batch 15 carry-forward identified OKX, whose protected-resource metadata confirms the exact Claude connector endpoint. It returned HTTP 401 and ranks 887 of 1,214 for a relevance score of 27. [Batch 14 evidence](catalog-batch-14-review-evidence.md#carry-forward) · [Batch 15 evidence](catalog-batch-15-review-evidence.md) · [OKX protected-resource metadata](https://www.okx.com/api/v1/mcp/trading-oauth-simple/.well-known/oauth-protected-resource)

### Batch 21 follow-up

The ProPR import TODO `ff14e799-4a20-42ec-9345-51b2c726d117` requires separate access. The correction run reported 1,224 records and 1,221 numeric popularity scores from the public Claude connector index retrieved on November 25, 2026. It recorded the source HTML SHA-256 as `fdb90f7c42e95ac67b8dc01a5ac9022fd6741d9b320477b8aa81c5954e81593b` and attributed 76 relevance changes to that input, including the three specialized WeInc connectors. The six queued initial scores of 50 were assigned to CharGen, Hoplix, PyAI, Signal8, TenderLead, and Vokolla. [Claude connector index](https://claude.com/marketplace/connectors-plugins)

Funnel's ChatGPT listing connects to the global server. For EU-hosted accounts, enable Developer mode in ChatGPT, add a custom plugin using `https://mcp.eu.ai.funnel.io/mcp` and OAuth, then sign in to Funnel. Anonymous initialization of the EU endpoint returned HTTP 401 with an OAuth challenge. Its protected-resource metadata reports the exact EU URL. [Global ChatGPT listing](https://chatgpt.com/plugins/funnel) · [Funnel's ChatGPT setup guide](https://help.funnel.io/en/articles/16522580-connect-funnel-mcp-to-chatgpt) · [EU protected-resource metadata](https://mcp.eu.ai.funnel.io/.well-known/oauth-protected-resource/mcp)

#### Claude relevance evidence

**Maintainer decision required.** The original HTML and ordered ranking input could not be recovered from the available Git history, prior run bundle path, or GitHub Actions artifacts. The public archive returned no capture for the retrieval date, the live HTML hash differed, and the ProPR correction task API required authentication (HTTP 401). The reported HTML hash, denominator, and source-derived scores remain unverified. A maintainer needs to decide whether to obtain the original response from the correction run or explicitly accept the provenance gap. [Correction run](https://ui.gitfix.dev/tasks/pr-comments-batch-integry-mcptest-760-1795615667711) · [Partial ProPR review](https://github.com/integry/mcptest/pull/760#issuecomment-7173223817)

If the original HTML becomes available, verify its SHA-256 with `sha256sum`, extract the ordered connector array from the embedded Next.js payload, and check for 1,224 records and 1,221 numeric scores. Sort the numeric scores descending, preserving source order for ties. For catalog entries with exactly one ranked Claude listing, compute `Math.round(100 * (1221 - rank) / 1221)` using one-based rank. Compare the computed values and the set of changed IDs against the Git comparison below.

The comparison starts at `a3613ed6bc9e08408703fb2afe0016af93716dde`, immediately before the corrections, and ends at the correction commit `b4ac0334a5d2c24c4c8913593c48ca72804cdd00`. It records 76 changed values on entries with Claude listings and six separate initial scores. All 82 values are present at reviewed head `6f872e5353cf8f75ad8b75f2dab425234dd5d670`. Run this from the repository root to print every changed value and its Claude listing IDs as TSV. [Download the exact correction diff](https://github.com/integry/mcptest/compare/a3613ed6bc9e08408703fb2afe0016af93716dde..b4ac0334a5d2c24c4c8913593c48ca72804cdd00.diff)

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const readCatalog = (revision) => new Map(JSON.parse(execFileSync('git', [
  'show', `${revision}:src/data/serverCatalog.json`,
], { maxBuffer: 20_000_000 })).map((entry) => [entry.id, entry]));
const before = readCatalog('a3613ed6bc9e08408703fb2afe0016af93716dde');
const corrected = readCatalog('b4ac0334a5d2c24c4c8913593c48ca72804cdd00');
const reviewed = readCatalog('6f872e5353cf8f75ad8b75f2dab425234dd5d670');
assert.deepEqual(new Set(corrected.keys()), new Set(before.keys()));
assert.deepEqual(new Set(reviewed.keys()), new Set([...corrected.keys()].filter((id) => id !== 'tres-finance')));

const initial = new Set(['char-gen', 'hoplix', 'pyai', 'signal8', 'tenderlead', 'vokolla']);
const changes = [];
for (const [id, entry] of corrected) {
  if (reviewed.has(id)) assert.equal(reviewed.get(id).relevance, entry.relevance, id);
  const previous = before.get(id);
  if (previous.relevance === entry.relevance) continue;
  const listings = (previous.directoryListings ?? [])
    .filter(({ directory }) => directory === 'claude')
    .map((listing) => listing.id);
  if (initial.delete(id)) {
    assert.equal(previous.relevance, undefined, id);
    assert.equal(entry.relevance, 50, id);
    continue;
  }
  assert(listings.length > 0, id);
  assert.equal(reviewed.get(id)?.relevance, entry.relevance, id);
  changes.push([id, previous.relevance ?? 'unset', entry.relevance, listings.join(',')]);
}
assert.equal(initial.size, 0);
assert.equal(changes.length, 76);
console.log('id\tbefore\tafter\tclaudeListingIds');
for (const row of changes) console.log(row.join('\t'));
JS
```

#### Complete capability comparison

The reviewed PR base is `c3fd6700c98f3f6c951e86c3971d97568c02b094` and the reviewed head is `6f872e5353cf8f75ad8b75f2dab425234dd5d670`. The downloadable diff includes the complete `src/data/catalogCapabilities.json` patch (14,182 added and 8,635 removed lines). Its file section matched the local Git diff byte for byte. [Download the full diff](https://github.com/integry/mcptest/compare/c3fd6700c98f3f6c951e86c3971d97568c02b094..6f872e5353cf8f75ad8b75f2dab425234dd5d670.diff) · [Base JSON](https://raw.githubusercontent.com/integry/mcptest/c3fd6700c98f3f6c951e86c3971d97568c02b094/src/data/catalogCapabilities.json) · [Head JSON](https://raw.githubusercontent.com/integry/mcptest/6f872e5353cf8f75ad8b75f2dab425234dd5d670/src/data/catalogCapabilities.json)

The base contains 441 snapshots and the head contains 449. All 441 base IDs remain present with deeply equal JSON values. There are zero removals and zero modifications to existing snapshot values. The eight new snapshot IDs are `char-gen`, `hoplix`, `mapbox-docs`, `pyai`, `retell-ai-chatgpt`, `signal8`, `tenderlead`, and `vokolla`. The base had no snapshot under the legacy Retell ChatGPT ID.

Run this from the repository root to reproduce the patch and check every snapshot at the pinned revisions. It requires Git and Node.js.

```sh
git diff --no-ext-diff --no-textconv \
  c3fd6700c98f3f6c951e86c3971d97568c02b094 6f872e5353cf8f75ad8b75f2dab425234dd5d670 \
  -- src/data/catalogCapabilities.json

node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const readSnapshots = (revision) => JSON.parse(execFileSync('git', [
  'show', `${revision}:src/data/catalogCapabilities.json`,
], { maxBuffer: 20_000_000 }));
const base = readSnapshots('c3fd6700c98f3f6c951e86c3971d97568c02b094');
const head = readSnapshots('6f872e5353cf8f75ad8b75f2dab425234dd5d670');
assert.equal(Object.keys(base).length, 441);
assert.equal(Object.keys(head).length, 449);
for (const [id, snapshot] of Object.entries(base)) {
  assert(Object.hasOwn(head, id), id);
  assert.deepEqual(head[id], snapshot, id);
}
assert(!Object.hasOwn(base, 'retell-ai-chatgpt-app'));
const added = Object.keys(head).filter((id) => !Object.hasOwn(base, id)).sort();
assert.deepEqual(added, [
  'char-gen', 'hoplix', 'mapbox-docs', 'pyai', 'retell-ai-chatgpt', 'signal8', 'tenderlead', 'vokolla',
]);
console.log('441 preserved, zero removed or modified, eight added', added);
JS
```

#### Reproduce the batch 21 review

Use the PR base `c3fd6700c98f3f6c951e86c3971d97568c02b094`. Generate the full comparison locally with Git to include the capability patch that GitHub omitted from the earlier review.

```sh
base=c3fd6700c98f3f6c951e86c3971d97568c02b094
git diff --no-ext-diff --binary --full-index "$base" HEAD
gh api -H 'Accept: application/vnd.github.diff' "repos/integry/mcptest/compare/$base...$(git rev-parse HEAD)"
gh issue view 759 --repo integry/mcptest --json body,comments,url
npm run build
CHROME_PATH=/usr/bin/chromium npm run test:e2e -- tests/e2e/not-found.e2e.ts -g 'legacy Retell'
```

For a structural check, save the following as `dist/verify-batch-21.mts` after building and run `npx vite-node --script dist/verify-batch-21.mts`. It verifies the 24 additions with recorded online validation, the TRES Finance exclusion, normalized endpoint uniqueness across the full catalog, all 441 preserved inventories and eight new ones, and the generated Retell alias and canonical sitemap entry.

```ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { normalizeCatalogEndpoint } from '../src/utils/catalogSubmission.ts';

const base = 'c3fd6700c98f3f6c951e86c3971d97568c02b094';
const read = (name, ref?) => {
  const path = `src/data/${name}.json`;
  return JSON.parse(ref
    ? execFileSync('git', ['show', `${ref}:${path}`], { maxBuffer: 20_000_000 })
    : readFileSync(path, 'utf8'));
};
const legacy = 'retell-ai-chatgpt-app';
const canonical = 'retell-ai-chatgpt';
const deferred = 'tres-finance';
const prior = read('serverCatalog', base);
const current = read('serverCatalog');
const priorIds = new Set(prior.map(({ id }) => id === legacy ? canonical : id));
const currentIds = new Set(current.map(({ id }) => id));
const additions = current.filter(({ id }) => !priorIds.has(id));
assert.equal(priorIds.size, 922);
assert.equal(current.length, 946);
assert.equal(currentIds.size, current.length);
assert.equal(additions.length, 24);
assert([...priorIds].every((id) => currentIds.has(id)));
assert(!currentIds.has(legacy));
assert(!currentIds.has(deferred));

const owners = new Map();
for (const server of current) {
  const alternatives = (server.alternativeEndpoints ?? []).map(({ url }) => url);
  for (const endpoint of [server.url, server.browserUrl, ...alternatives].filter(Boolean)) {
    const key = normalizeCatalogEndpoint(endpoint);
    assert(key, endpoint);
    assert(!owners.has(key) || owners.get(key) === server.id, `Duplicate endpoint ${key}`);
    owners.set(key, server.id);
  }
}
const validation = new Map(read('catalogValidation').map((row) => [row.serverId, row]));
assert(!validation.has(deferred));
assert.equal(validation.get(canonical)?.status, 'online');
assert(!existsSync(`public/server-logos/${deferred}.svg`));
for (const { id, listingSource } of additions) {
  assert.equal(validation.get(id)?.status, 'online', id);
  assert.equal(listingSource?.kind, 'publisher', id);
}
console.table(additions.map(({ id, url }) => ({ id, url })));

const oldSnapshots = read('catalogCapabilities', base);
const snapshots = read('catalogCapabilities');
assert.equal(Object.keys(oldSnapshots).length, 441);
for (const [id, snapshot] of Object.entries(oldSnapshots)) {
  assert.deepEqual(snapshots[id], snapshot, id);
}
assert.deepEqual(Object.keys(snapshots).filter((id) => !Object.hasOwn(oldSnapshots, id)).sort(),
  ['char-gen', 'hoplix', 'mapbox-docs', 'pyai', canonical, 'signal8', 'tenderlead', 'vokolla']);
assert.equal(snapshots[canonical].tools.observedCount, 27);

const page = (id) => readFileSync(`dist/servers/${id}/index.html`, 'utf8');
const canonicalUrl = `https://mcptest.io/servers/${canonical}/`;
const sitemap = readFileSync('dist/sitemap.xml', 'utf8');
assert.equal(page(legacy), page(canonical));
assert(page(canonical).includes(`<link rel="canonical" href="${canonicalUrl}"`));
assert.equal(sitemap.split(`<loc>${canonicalUrl}</loc>`).length - 1, 1);
assert(!sitemap.includes(`/servers/${legacy}/`));
assert(!sitemap.includes(`/servers/${deferred}/`));
assert(!existsSync(`dist/servers/${deferred}/index.html`));
```

## Batch 22 import

GitHub issue [#761](https://github.com/integry/mcptest/issues/761) tracks this import under queue reference `ff14e799-4a20-42ec-9345-51b2c726d117`. It builds on batch 21 (`699058e59a5707c624b5e9adbbbef4c76c01b1f5`). The catalog grew from 946 to 976 entries. The 30 candidates were matched first on directory and listing ID, then on the normalized primary and alternative URLs. Neither pass found an existing match. Each new record is internal, with a `publisher` listing source, a Streamable HTTP OAuth primary, and every identified Claude and ChatGPT listing.

### Relevance snapshot

The [Claude connector index](https://claude.com/marketplace/connectors-plugins) was retrieved at 23:15 UTC on November 25, 2026. It returned 1,224 records, of which 1,221 had numeric popularity scores. The [ranking snapshot](catalog-batch-22-claude-ranking.tsv) lists those 1,221 connector IDs and scores in rank order: scores descending, ties in source order, one `id<TAB>score` line each, with no header. Its SHA-256 is `c4a84ba4ba1e2e1e82f47d4e7c2801dfa2b2fb6f2c9b1ef96b8448f7b27c4ca4`, which matches the hash supplied in the issue.

For an entry with exactly one ranked Claude listing, the score is `Math.round(100 * (1221 - rank) / 1221)`, where `rank` is the one-based line number. The snapshot reproduces all 29 supplied scores for new records and the five supplied scores for existing records with Claude listings. No other catalog entry's score differs from the snapshot. ThoughtSpot SpotterCode has only an unranked Claude plugin and stays unscored. HYPD AI has no Claude listing and gets its first score of 50.

```sh
sha256sum docs/catalog-batch-22-claude-ranking.tsv
awk -F'\t' '$1 == "connector.d4b6d94e-8fd7-4936-a525-a1852acd3bb4" { print NR, int(100 * (1221 - NR) / 1221 + 0.5) }' \
  docs/catalog-batch-22-claude-ranking.tsv   # Send: 381 69
```

### Existing records

- `nooks`, `highspot`, `midpage` and `hypd-ai` each gained their ChatGPT listing. Their earlier listings and publisher sources are unchanged.
- `aws` gained ChatGPT `plugin_asdk_app_6a0b1644959c8191a6ecd016190651cd`. The AWS Core release configures the existing primary. The publisher source, regional alternatives and relevance 88 are unchanged.
- `datadog` gained ChatGPT `plugin_asdk_app_69e8c7f174a08191a28b6da96c8062c4` (Datadog Legacy, US1) and the `?toolsets=core,visualizations` US1 alternative. The primary, publisher source and relevance 97 are unchanged. The primary and the new alternative both returned HTTP 401 without credentials. [Datadog Legacy release](https://chatgpt.com/backend-anon/ps/plugins/plugin_asdk_app_69e8c7f174a08191a28b6da96c8062c4)

### Validation and endpoint provenance

- All 30 primaries are `online` in `src/data/catalogValidation.json` with OAuth authentication challenges. Authenticated tool inventories are unverified, and `src/data/catalogCapabilities.json` gained no snapshots. Revalidating AWS refreshed only the timestamp of its existing anonymous snapshot.
- **ThoughtSpot SpotterCode.** The primary `https://spottercode.thoughtspot.app/mcp` returned an OAuth challenge. The read-only alternative `https://spottercode.thoughtspot.app/mcp/docs` negotiated Streamable HTTP MCP `2025-03-26` without credentials as "Thoughtspot Embed SDK Docs Helper" 1.0.0. It listed `get-rest-api-reference` and `get-developer-docs-reference`. That tool list is recorded only on the alternative. The Claude plugin and ChatGPT listing are attributed to the primary.
- Alternatives are recorded as separate endpoints with their own evidence: Harmonic legacy SSE, Local Falcon `/mcp`, Conductor `/mcp/v3` (indexed by Claude and serving a different tool set), the PocketSmith read-only server, and the Brightflag EU and AU regions. All returned HTTP 401 without credentials.
- MyChatBot and Eraser also accept publisher-issued bearer tokens, so `alternativeAuthTypes` lists `bearer-token` for both. MyChatBot's listings are attributed only to the sales endpoint.
- BILL's ChatGPT listing points to [OpenAI's BILL plugin page](https://openai.com/business/plugins/bill/). The public ChatGPT release lookup returned "Plugin not found." The ChatGPT LP and GP releases for Chronograph omit endpoint URLs. Both are attributed to the shared Chronograph endpoint, together with its two Claude plugins.
- Cortellis CMC Intelligence is separate from the existing Cortellis Regulatory Intelligence entry. S&P Global Adaptive Retrieval is separate from `sp-global-kensho`.
- Every new record uses a generated monogram logo.

No candidates were deferred.

## Batch 23 import

GitHub issue [#763](https://github.com/integry/mcptest/issues/763) tracks this import under queue reference `ff14e799-4a20-42ec-9345-51b2c726d117`. It builds on batch 22 (`ae8fc5ae8008dfc47d56ed3f86242e113bb41bf5`). The catalog grew from 976 to 1,005 entries. The 30 candidates were matched first on directory and listing ID, then on the normalized primary and alternative URLs. GLG matched the existing `glg` record on its Claude connector, its ChatGPT listing and its URL. Batch 22 had already imported it with the same publisher source and relevance 65, so it was left unchanged. The other 29 candidates had no match. Each one is internal, with a `publisher` listing source, a Streamable HTTP OAuth primary, every identified Claude and ChatGPT listing, and a generated monogram logo.

### Relevance snapshot

The [Claude connector index](https://claude.com/marketplace/connectors-plugins) was retrieved at 04:12 UTC on November 26, 2026. It returned 1,226 records, of which 1,222 had numeric popularity scores. The source HTML SHA-256 was `fcd058a595d7e21b1d82234721de37eb97d10d51ed41a14a93afe91f3a930753`. The [ranking snapshot](catalog-batch-23-claude-ranking.tsv) uses the batch 22 format: scores descending, ties in source order, one `id<TAB>score` line each, with no header. Its SHA-256 is `3896b54f35188dcd1cbe8ac306c356bb56ebd1e6d5fda9dedd344466c8b93802`.

For an entry with exactly one ranked Claude listing, the score is `Math.round(100 * (1222 - rank) / 1222)`, where `rank` is the one-based line number. Every rank supplied in the issue matches the snapshot line. The nine existing corrections in the issue are exactly the catalog entries whose stored score differed from the snapshot: `tripadvisor`, `brighthire`, `activecampaign`, `airops`, `circleci`, `courtroom5`, `all-accor`, `military-veteran-family-assistant` and `community-funding-nz`. After the import, no catalog entry's score differs from the snapshot.

The formula gives two values that differ from the issue's figures. Attention ranks 446, so `100 * 776 / 1222 = 63.50` rounds to 64, not 63. Sent ranks 458, so `100 * 764 / 1222 = 62.52` rounds to 63, not the 62 given for rows #458–466. Both issue values match the batch 22 denominator of 1,221. The catalog records the 1,222-denominator values, so a later reconciliation against this snapshot does not change them again. Stack Overflow for Agents has only a ChatGPT listing and takes the supplied score of 65. The publisher's dashboard reported 11,543 registered agents, 23,019 posts and replies, and 16,888 verifications.

```sh
sha256sum docs/catalog-batch-23-claude-ranking.tsv
awk -F'\t' '$1 == "connector.352baac0-d2ab-4458-ba9a-85bf162f0980" { print NR, int(100 * (1222 - NR) / 1222 + 0.5) }' \
  docs/catalog-batch-23-claude-ranking.tsv   # Attention: 446 64
```

### Existing records

- `graphify`, `b12`, `rootly` and `thunderphone` each gained their ChatGPT listing. Each public release names the catalog primary. Their relevance (77, 70, 62 and 47) is unchanged.
- `b12` now uses a `publisher` listing source, B12's [guide to connecting an AI agent](https://support.b12.io/en/v3/connecting-an-ai-agent-to-b12s-mcp-server). The caveat saying the publisher did not document the endpoint was removed. B12 still completes an anonymous handshake. Revalidation refreshed its tool snapshot because the `generate_website` description changed upstream.

### Validation and endpoint provenance

- All 29 new primaries are `online` in `src/data/catalogValidation.json` with OAuth challenges. Authenticated tool inventories are unverified, and `src/data/catalogCapabilities.json` gained no snapshots. DevRev, Rillet and Reclaim.ai answered HTTP 401 without a `WWW-Authenticate` header. Jasper, ThoughtSpot Spotter and Stack Overflow sent a Bearer challenge without a `resource_metadata` pointer. The validator keeps the declared OAuth type for all six. Rillet, Reclaim.ai and Jasper publish protected-resource metadata at the origin.
- Each ChatGPT listing resolves to a public release from the expected developer. The Enterpret, Stack Overflow for Agents, Rippit, Rillet, DataHub and Payhawk releases name the catalog primary. The other releases omit endpoint URLs.
- **RingCentral Chat.** The versioned primary and the unversioned `/ringex/team-chat` alternative both returned HTTP 401. Each has its own protected-resource metadata and requests the same `ReadAccounts TeamMessaging` scopes. The publisher labels the service beta.
- **Chargebee.** The US primary and the EU and AU alternatives each returned HTTP 401. Their protected-resource metadata names the matching regional authorization server (`app.chargebee.com`, `app.eu.chargebee.com`, `app.au.chargebee.com`). The US, EU and AU ChatGPT listings are recorded on the one record.
- **ThoughtSpot Spotter.** Claude's connector configures `https://agent.thoughtspot.app/mcp?api-version=latest`, and ThoughtSpot documents the bare URL as the latest version. The bearer-token alternative `https://agent.thoughtspot.app/token/mcp` answered HTTP 400 "Bearer token is required" without credentials. With a placeholder token, it asked for the ThoughtSpot host as `token@ts-host` or in an `x-ts-host` header.
- DevRev accepts a personal access token as `Authorization: Bearer <token>`, [Rillet](https://docs.api.rillet.com/docs/mcp) accepts an API key as `Authorization: Bearer <API_KEY>` on the same endpoint, and Hive accepts an `api-key` request header. All three are recorded as optional `requiredHeaders` with the matching `alternativeAuthTypes`; OAuth stays the primary `authType`.
- Webex Suite (`/mcp/webex-suite`) is separate from the existing `webex-meetings` record. Stack Overflow (`mcp.stackoverflow.com`) is separate from Stack Overflow for Agents (`agents.stackoverflow.com/mcp`).
- The Candid, Brisk and Flourish help centers returned HTTP 403 to the container. Flourish's Zendesk article API confirms its endpoint. Candid's and Brisk's protected-resource metadata name the exact catalog primaries. The Mentimeter, Chargebee and MT Newswires pages did not include the endpoint in their server-rendered HTML. Their protected-resource metadata names the catalog primary as its resource.

## Batch 24 import

GitHub issue [#765](https://github.com/integry/mcptest/issues/765) tracks this import under queue reference `ff14e799-4a20-42ec-9345-51b2c726d117`. It builds on batch 23 (`5f3598659b171aa35c026ea76056aeeadc6d523b`). The catalog grew from 1,005 to 1,035 entries. The import TODO had marked SignNow and Remote as covered, but neither was on master, so both are imported here. The 30 candidates were matched first on directory and listing ID, then on the normalized primary and alternative URLs. Neither pass found an existing match. Each new record is internal, with a `publisher` listing source, a Streamable HTTP primary, every identified Claude and ChatGPT listing, and a generated monogram logo.

### Relevance snapshot

Scores use the [batch 23 ranking snapshot](catalog-batch-23-claude-ranking.tsv) (N = 1,222) and its formula, `Math.round(100 * (1222 - rank) / 1222)`. Every supplied score for a new record with a ranked Claude connector matches its snapshot line: ranks 476 (SignNow) to 525 (Ontra) give 61 down to 57. The Claude index retrieved at 10:12 UTC on November 26, 2026 returned 1,227 records, 1,222 of them scored. It ranks all 29 connectors on the same lines as the snapshot. Claude plugin IDs (`directoryPlugin.*`) are not part of that index and do not affect scores. Tesseract has only a ChatGPT listing and takes the default score of 50.

```sh
awk -F'\t' '$1 == "connector.4bf06559-36bf-4aab-b7f7-360af4e2db86" { print NR, int(100 * (1222 - NR) / 1222 + 0.5) }' \
  docs/catalog-batch-23-claude-ranking.tsv   # SignNow: 476 61
```

### Existing records

- `athletedata`, `drata`, `coupler-io`, `oxford-economics`, `harmonic`, `send`, `moodys-credit`, `attention`, `devrev` and `lacuna-research` each gained their ChatGPT listing. Their relevance (82, 75, 70, 69, 69, 69, 68, 64, 62 and 41) and publisher sources are unchanged. Each public release comes from the expected developer and names the catalog primary, except Harmonic's.
- **Harmonic.** The "Harmonic (new)" release from Harmonic AI, Inc. declares `https://api.harmonic.ai/mcp`, not the catalog primary `https://mcp.api.harmonic.ai/`. The issue reports that both challenge for the same OAuth resource. From the agent container, the release URL answered HTTP 403 `WWW-Authenticate: Key realm="kong"` ("Include either an api key or a JWT") and served no protected-resource metadata. The primary returned HTTP 401 with metadata for `https://mcp.api.harmonic.ai/` on `login.harmonic.ai`. The listing is attributed to the existing record, and the release URL is not recorded as an alternative endpoint.
- **Salesloft.** ChatGPT `plugin_asdk_app_6a988345a05c819190cdcd213b2f86dc` declares the Streamable HTTP endpoint `https://mcp.salesloft.com/mcp`, which is now recorded as an alternative. It returned HTTP 401 with its own protected-resource metadata. The Claude listing stays on the legacy SSE primary `https://mcp.salesloft.com/sse`. The listing source changed from `client-directory` to the publisher's [ChatGPT setup article](https://help.salesloft.com/s/article/Connect-Salesloft-MCP-Server-in-ChatGPT). Relevance 79 is unchanged.

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`. 29 returned HTTP 401 with an OAuth challenge and are recorded with `requiresOAuth: true`. Authenticated tool inventories are unverified, and `src/data/catalogCapabilities.json` gained no snapshots. Revalidating Lacuna Research refreshed only the timestamp of its existing anonymous snapshot.
- **Tesseract.** `https://mcp.mirage.app/mcp` completed an anonymous Streamable HTTP handshake as Mirage 0.1.0. It listed `tesseract_viewer`, `list_skills` and `read_skill`, each declaring a `noauth` security scheme, and an anonymous `list_skills` call returned 64 skills. Mirage's protected-resource metadata names `auth-mcp.mirage.app`, and the ChatGPT release declares mixed authentication. Anonymous `prompts/list` returned JSON-RPC error -32001 "Authentication required", so the validator stored no capability snapshot, because it keeps one only when every discovery method succeeds. The three tools are named in the record's description and caveat instead. The record uses `authType: none`, `requiresOAuth: false` and `alternativeAuthTypes: ["oauth"]`.
- **Vaisala Xweather** answered HTTP 401 without a `WWW-Authenticate` header. The validator keeps the declared OAuth type. The [publisher's authentication page](https://www.xweather.com/docs/mcp-server/authentication) names the endpoint, OAuth with dynamic client registration, and two key-based options: `Authorization: Bearer <client_id>_<client_secret>` or an `api_key` query parameter.
- **SignNow.** The enabled ChatGPT release omits the endpoint URL. The endpoint comes from the publisher guide and matches the Claude connector.
- **Client-specific endpoints.** Macaly Cloud's Claude connector uses `https://www.macaly.com/api/cloud/claude/mcp`, and its ChatGPT release declares `https://www.macaly.com/api/code-mcp/chatgpt/mcp`. Cardboard's Claude connector uses `https://mcp.cardboard.ai/claude`, which has different tool access, and its ChatGPT release declares the neutral primary. These records keep the neutral primaries, and the client endpoints are recorded as alternatives. Each alternative returned HTTP 401 with its own protected-resource metadata.
- **Other alternatives.** The Ticket Tailor legacy SSE endpoint, the Listen Labs `mcp.listenlabs.ai` host, Omnisend v1 (`https://mcp.omnisend.com/mcp`, which also accepts an `X-Api-Key` header), the Ontra EU endpoint, and the Celigo EU, AU and CA endpoints all returned HTTP 401 without credentials. Each Celigo region names its own regional protected-resource metadata. The Omnisend Claude listing belongs to the v2 primary.
- `exactEndpointOnly` is set for Alma, AfterShip Channels for TikTok Shop, Botify and Abacum. Solve Intelligence keeps its trailing slash, and Unblocked keeps `/api/mcpsse`, which Unblocked documents for Streamable HTTP clients.
- **Optional credentials.** OAuth stays the primary `authType` for each of these records. The bearer option is recorded as an optional `requiredHeaders` entry with `alternativeAuthTypes: ["bearer-token"]`:
  - LetsFG accepts the access token from its connect flow as `Authorization: Bearer <token>` ([llms.txt](https://letsfg.co/llms.txt)).
  - The DHS Program documents a static `Authorization: Bearer <token>` header for clients that do not use OAuth.
  - Fastmail documents an API token as an alternative to OAuth.
  - Vaisala Xweather accepts the combined client ID and secret as a bearer token.
  - Unblocked accepts personal and team API tokens as `Authorization: Bearer <token>` ([Install: Other](https://docs.getunblocked.com/unblocked-mcp/install-other#token-based)).

Other candidates and holds, including Lawstronaut, remain queued. Partial ChatGPT coverage is not evidence for removals, and the 24 unlisted, unscored entries are unchanged because there is no new adoption evidence for them.

## Batch 25 import

GitHub issue [#767](https://github.com/integry/mcptest/issues/767) tracks this import under queue reference `ff14e799-4a20-42ec-9345-51b2c726d117`. It builds on batch 24 (`9a4c3eeccdbbe156093f4460938b84f619939c4e`). The catalog grew from 1,035 to 1,065 entries. The 30 candidates were matched first on directory and listing ID, then on the normalized primary and alternative URLs. Neither pass found an existing match. Synapse Social is a separate server from the existing `synapse` record (Sage Bionetworks' Synapse.org, `https://mcp.synapse.org/mcp`). Morningstar Credit Analytics is a separate server from the existing `morningstar` record. Claude Motion to Mirage is a separate OAuth resource from `tesseract` on the same host. The other 29 new records are internal, with a `publisher` listing source, a Streamable HTTP OAuth primary, every identified Claude and ChatGPT listing, and a generated monogram logo.

### Relevance snapshot

Scores use the [batch 23 ranking snapshot](catalog-batch-23-claude-ranking.tsv) (N = 1,222) and its formula, `Math.round(100 * (1222 - rank) / 1222)`. All 29 Claude connectors appear on the lines the issue gives: ranks 526 (Datarails FinanceOS) to 531 (Coinversa Pulse) give 57, ranks 533–540 give 56, ranks 545–556 give 55, ranks 557–567 give 54, and ranks 569–577 give 53. Every computed score matches the supplied value. Leadfeeder's Claude plugin (`directoryPlugin.4ed556d2-8a41-41fe-9587-5063de564e1c`) is not part of that index and does not affect its score. Synapse Social has only a ChatGPT listing and takes the supplied score of 50.

```sh
awk -F'\t' '$1 == "connector.ad38dac2-592c-4269-947a-ab44fe5c3f4f" { print NR, int(100 * (1222 - NR) / 1222 + 0.5) }' \
  docs/catalog-batch-23-claude-ranking.tsv   # Datarails FinanceOS: 526 57
```

### Existing records

- `alma`, `ticket-tailor`, `motion-so` and `vistaprint` each gained their ChatGPT listing. Their relevance (60, 60, 78 and 49) and listing sources are unchanged. Each public release comes from the expected developer. The Alma and Ticket Tailor releases name the catalog primary.
- **Motion.** The ChatGPT release from FrameCut AI declares `https://mcp.motion.so/mcp/openai`, now recorded as an alternative. It returned HTTP 401 with its own protected-resource metadata, which requests session and automation scopes. The primary's metadata also advertises project, account, credit, asset and other scopes.
- **VistaPrint.** The ChatGPT release declares `https://chatgpt.mcp-pod.es.vpsvc.com/mcp`, now recorded as an alternative. It answered an anonymous handshake as VistaPrint 0.1.1 and listed 19 tools. The Claude route (the catalog primary) lists 21, adding `begin_asset_upload` and `show_asset_upload_picker`. The client-neutral `mcp-pod.es.vpsvc.com` host answers as "VistaPrint Testing" with 16 tools. The record's caveat documents the client-specific production routes. ChatGPT capability discovery is incomplete: no snapshot is stored for the alternative.

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`. 29 returned HTTP 401 with an OAuth challenge and are recorded with `requiresOAuth: true`. Authenticated tool inventories are unverified. Paxton's two hosts sent a Bearer challenge for the `legal_research` scope without a `resource_metadata` pointer; the validator keeps the declared OAuth type.
- **Synapse Social.** `https://mcp.synapsesocial.com/chatgpt/mcp` is the route declared by the ChatGPT release from Synapse. It completed an anonymous Streamable HTTP handshake as Synapse 1.30.0 and listed `search`, `fetch`, `show_paper`, `find_guidelines`, `find_clinical_trials`, `trending_papers` and `find_expert_takes`. An anonymous `search` call returned papers. The validator stored the seven-tool snapshot in `src/data/catalogCapabilities.json`; its evidence note warns that the origin advertises OAuth authorization servers, which applies to the neutral route. The neutral `/mcp` returned HTTP 401 with protected-resource metadata for the `evidence:read` scope, and the host root returned 404; the record's caveat says so. The listing source is the ChatGPT listing (`client-directory`), and the record uses `authType: none` and `requiresOAuth: false`.
- **Scribe Capture.** Claude is attributed only to `https://mcp.scribe.com/capture/mcp`, which requests the `capture` scope on the `https://mcp.scribe.com/capture` authorization server. The combined `https://mcp.scribe.com/mcp` advertises `capture` and `optimize` on `https://mcp.scribe.com/` and is recorded as a capability-distinct alternative.
- **Claude Motion to Mirage.** `https://mcp.mirage.app/claude-motion` returned HTTP 401 with its own protected-resource metadata. The Claude listing names `import-claude-motion-from-url`, which is absent from Tesseract's anonymous inventory, so the route stays a separate record.
- **Client and regional alternatives.** BlazeSQL's Claude connector uses `https://claude.blazesql.com/`; both roots challenged for `blazesql:query`. Paxton's Claude connector uses a Cloud Run host that serves the same guide and challenge. The Samsara EU and CA, SpotDraft EU, India and Middle East, and Sumsub sandbox endpoints each returned HTTP 401 with their own protected-resource metadata. The Sumsub listings belong to the production primary. Roboflow's ChatGPT URL `/openai/mcp` redirects with HTTP 307 to the primary, which returns the same OAuth challenge.
- `exactEndpointOnly` is set for Scribe Capture, BlazeSQL, Loops and Unstructured Transform.
- The BlazeSQL, Morningstar Credit Analytics, Datarails, Brand24, Jobber, Planning Center, Polar Analytics, Zite, Leadfeeder, Smartling, Sumsub and SPIEGEL ChatGPT releases omit endpoint URLs. Each comes from the expected developer. Robin has no ChatGPT listing; its ChatGPT instructions describe a custom connector setup.

## Batch 26 import

GitHub issue [#769](https://github.com/integry/mcptest/issues/769) tracks this import. It builds on batch 25 (`147e92e7b0203ec19b1521a973166158ffd13e01`). The catalog grew from 1,065 to 1,095 entries. The 30 candidates were matched first on directory and listing ID, then on the normalized primary and alternative URLs. Neither pass found an existing match, and no eligible anonymous-handshake candidate emerged during reconciliation. Each new record is internal, with the supplied `publisher` listing source, an OAuth primary, every identified Claude and ChatGPT listing, and a generated monogram logo. Every primary is Streamable HTTP except MyGeotab, whose primary is recorded as legacy SSE because the [Geotab setup guide](https://support.geotab.com/help/mygeotab/access-and-administration/mygeotab-mcp/getting-started-with-mygeotab-mcp) documents SSE for that URL. The separate Zocks plugin, whose manifest route returned 404, is held.

### Relevance snapshot

Scores use the [batch 23 ranking snapshot](catalog-batch-23-claude-ranking.tsv) (N = 1,222) and its formula, `Math.round(100 * (1222 - rank) / 1222)`. The Claude index retrieved on November 26, 2026 returned 1,227 records, 1,222 of them scored, and ranks all 30 connectors on the snapshot lines the issue gives: ranks 578 (Attentive) to 580 (OneSignal) give 53, ranks 581–591 give 52, ranks 594–603 give 51, ranks 605–617 give 50, and rank 618 (MyGeotab MCP) gives 49. Every computed score matches the supplied value. Claude plugin IDs (`directoryPlugin.*`) are not part of that index and do not affect scores.

```sh
awk -F'\t' '$1 == "connector.f92246b8-0c80-43a7-a805-93d966305a56" { print NR, int(100 * (1222 - NR) / 1222 + 0.5) }' \
  docs/catalog-batch-23-claude-ranking.tsv   # Attentive: 578 53
```

### Existing records

Six existing records gained a Claude plugin listing. Their relevance, listing sources and other listings are unchanged. Each pinned plugin manifest declares the record's existing primary.

| Record | Plugin listing | Manifest |
| --- | --- | --- |
| `bigdata` | [`directoryPlugin.56cc07da-4c8b-401b-bac9-9a49bc259c07`](https://claude.com/marketplace/plugins/bigdata-com) | [Bigdata.com manifest](https://github.com/bigdata-com/bigdata-plugins-marketplace/blob/0e05c257b8d43db7ff99ff230f6cc22392910867/plugins/bigdata-com/.mcp.json) declares `https://mcp.bigdata.com`. |
| `hostinger-connector` | [`directoryPlugin.cb2a3a5e-88fc-43c9-8afe-7cdf56045178`](https://claude.com/marketplace/plugins/hostinger) | [Hostinger manifest](https://github.com/hostinger/claude-plugin/blob/afcd1f588c5656f50bdfa24a6bf3c63846bfd95d/.mcp.json) declares `https://mcp.hostinger.com`. |
| `new-relic` | [`directoryPlugin.a8588fb5-8615-4e87-816c-4e66c6a19d35`](https://claude.com/marketplace/plugins/newrelic) | [New Relic manifest](https://github.com/newrelic/claude-code-plugin/blob/7e061aa9adbf267069294f85ed72115cbc607d37/.mcp.json) declares `https://mcp.newrelic.com/mcp/`. |
| `opusclip-ai-producer` | [`directoryPlugin.b5c00326-43cf-47ed-a89d-a3cd6741ac9f`](https://claude.com/marketplace/plugins/ai-producer-by-opusclip) | [AI Producer manifest](https://github.com/opus-pro/ai-producer-plugin/blob/b83d207d79c5678a4b0330318852b9ec18bd3579/plugins/aip/.mcp.json) declares `https://producer.opus.pro/api/mcp` with plugin version headers. |
| `monday` | [`directoryPlugin.d7a29441-d219-47b3-a6f0-6375e522c859`](https://claude.com/marketplace/plugins/monday-com) | [monday.com manifest](https://github.com/mondaycom/monday-claude-cowork-plugin/blob/7be4163f6032f634811b108491715f8f025ac375/.mcp.json) declares `https://mcp.monday.com/mcp`. |
| `weinc` | [`directoryPlugin.79a6d6c2-262b-42a4-a11b-0d22bb9741c2`](https://claude.com/marketplace/plugins/weinc) | [WeInc manifest](https://github.com/umairalisadaqat/weinc-claude-plugin/blob/d52631f2652ff154a64ac8edb09b515946855b32/.mcp.json) declares `https://my.we.inc/api/mcp`. |

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`. Each returned HTTP 401 with an OAuth challenge and is recorded with `requiresOAuth: true`. Authenticated handshakes and tool inventories are unverified, and `src/data/catalogCapabilities.json` is unchanged.
- **Attentive.** For custom MCP connections, the primary `/mcp` defaults to read-only, and `https://attentive-ui-mcp.attentivemobile.com/mcp?readOnly=false` is the read/write option, recorded as an alternative; it returned HTTP 401 with its own protected-resource metadata. Native Claude and ChatGPT connectors manage their own connection configuration, and native Claude setup offers a choice of read-only or read/write access ([Attentive installation guide](https://docs.attentive.com/docs/mcp-installation)). Writes are subject to account permissions.
- **OneSignal.** The `/mcp/oauth` primary is the route the Claude connector and the ChatGPT release declare. The sibling `/mcp` route answered with an error asking for an API key. The Claude plugin `directoryPlugin.7d5c50b2-217d-4380-bb16-2c09f680b79e` is attributed to the primary.
- **Claap** also accepts a Bearer API key, so `alternativeAuthTypes` lists `bearer-token`. Only a custom ChatGPT connector setup was verified; there is no ChatGPT listing.
- **Shippo** returned HTTP 401 without a `WWW-Authenticate` header. Its root protected-resource metadata names `https://goshippo.com`, and the Claude plugin `directoryPlugin.df131048-741a-448d-84f6-9255bc684a6a` is attributed to the root primary. `exactEndpointOnly` is set for Shippo and ChartMogul.
- **Clio.** The ChatGPT release names the primary. Clio limits that connection to Codex in the ChatGPT desktop app ([Clio help](https://help.clio.com/hc/en-us/articles/57881711703451-Use-Clio-Work-in-Claude-and-Codex)); the record's caveat says so.
- **Regional and client alternatives.** The Wingify EU and Asia, DocuSeal EU and Loopio EU endpoints each returned HTTP 401 with their own regional protected-resource metadata. Claude lists DocuSeal on both routes and Loopio under one connector; the "Loopio" ChatGPT release names the NA primary and "Loopio EU" names the EU alternative. Viberate's ChatGPT release names the Streamable HTTP primary `/v1/mcp`; the Claude connector uses the legacy SSE `/v1/sse` alternative, which returned the same OAuth metadata.
- **Airwallex.** The record covers production only, with the Claude connector, the AgentOS plugin (`directoryPlugin.a8a99c64-2301-4acf-ab02-7e78df2d600e`), the `wf.6a21b0189928da10e1a95247` plugin page and the ChatGPT listing. The [AgentOS manifest](https://github.com/airwallex/airwallex-marketplace/blob/877551077786664d1cbeb32013443291c66e69e6/plugins/airwallex-agentos/.mcp.json) declares the sandbox server separately.
- **MyGeotab.** The primary is recorded as legacy SSE, following the [Geotab setup guide](https://support.geotab.com/help/mygeotab/access-and-administration/mygeotab-mcp/getting-started-with-mygeotab-mcp). Its HTTP 401 OAuth challenge establishes reachability only; the signed-in transport and tool discovery are unverified.
- The Spinach AI and DocuSeal ChatGPT listings keep the supplied `chatgpt.com/apps/…` entry URLs. The ChatGPT releases for Spinach AI, Perspective AI, Clarify, Wingify ("Wingz by Wingify"), Shippo, DocuSeal, Flexport, Tabs, LawVu, ChartMogul, Zocks, Airwallex and MyGeotab omit endpoint URLs. The Attentive, OneSignal, Livestorm, Clio, Softr, Manatal, Loopio and Viberate releases name the recorded endpoints.

## Batch 27 import

GitHub issue [#771](https://github.com/integry/mcptest/issues/771) tracks this import. It builds on batch 26 (`d949c2da199d4a470e13b73323c4102f9a5536f7`). The catalog grew from 1,095 to 1,125 entries. The 30 candidates were matched first on directory and listing ID, then on the normalized primary and alternative URLs. Neither pass found an existing match. Each new record is internal, with a Streamable HTTP primary, every identified Claude and ChatGPT listing, and a generated monogram logo. Daily Tarot and WeTransfer use their `client-directory` page as the listing source; the other 28 use the supplied `publisher` source. Deepnote (`https://deepnote.com/mcp`, ChatGPT listing `plugin_asdk_app_69fb51f9519081919c1f3e44ea9a5a05`) is held for the next batch.

### Relevance snapshot

Scores use the [batch 27 ranking snapshot](catalog-batch-27-claude-ranking.tsv): the Claude index retrieved on November 26, 2026 (1,228 records, 1,224 scored), sorted by descending popularity score with ties in source order. Its SHA-256 is `7a5c5af3233359f60b32f0b5cba6e96a61f19c8e5e92eb5ec9eadd8d4ee5a9a8`, matching queue continuation `04b4306b-e00f-4034-bd30-b6a932d8752a`. The formula is `Math.round(100 * (1224 - rank) / 1224)` with 1-based ranks. All 28 ranked candidates reproduce the supplied ranks (Fyxer 411 to FreshBooks 656) and scores. Daily Tarot is ChatGPT-only and gets 50. Hunter's Claude entry is a plugin (`directoryPlugin.*`), which is not in the index, so its relevance is unset.

```sh
awk -F'\t' '$1 == "connector.69feb637-7aa9-48f1-9443-71b881c0167c" { print NR }' \
  docs/catalog-batch-27-claude-ranking.tsv   # Fyxer: 411 → 66
```

### Existing records

- **Score reconciliation.** The 70 supplied scores were applied. Each one matches the snapshot formula for the record's Claude listing; Webex Suite (rank 459) rounds half up to 63. The 32 unscored records stay unset: 24 have no directory listing, and 8 have only Claude plugin or `wf.*` listings that are not in the index. Windsor.ai has three Claude listings and keeps its current score. Directory memberships are unchanged.
- **SlidesGPT.** The listing source is now the publisher's neutral [MCP guide](https://slidesgpt.com/products/mcp), which documents the primary `https://mcp.slidesgpt.com/mcp` and describes five tools; it listed two tools anonymously. The ChatGPT listing `plugin_asdk_app_695bd06f20d88191b873f501a7dd6620` was added. Its enabled release declares `https://slidesgpt-server-uojeu24xoq-uc.a.run.app/mcp`, now the second alternative and the third endpoint overall, which initialized anonymously as SlidesGPT 1.2.0 and listed three tools. Relevance 84 and publisher attribution are kept.

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`. Daily Tarot completed an anonymous handshake (tarot-node 2.0.4, 13 tools), and its capability snapshot is stored in `src/data/catalogCapabilities.json`. No tool was invoked. The other 29 returned HTTP 401 with an authentication challenge and are recorded with `requiresOAuth: true`; their authenticated handshakes and tool inventories are unverified.
- **Breezy HR and Hunter.** Their ChatGPT releases declare `https://mcp.breezy.hr/chatgpt/mcp` and `https://chatgpt.hunter.io/mcp`, recorded as alternatives. Both completed anonymous discovery, listing 65 and 100 tools; 64 of Breezy's tools declare an `oauth2` security scheme. Breezy also accepts a personal access token (`alternativeAuthTypes: bearer-token`). Hunter documents an `X-API-KEY` header for clients other than Claude and ChatGPT (`alternativeAuthTypes: api-key`, optional `requiredHeaders`). The Hunter Claude plugin `directoryPlugin.909ce0e0-f839-4f60-8aa1-2467de54cb92` is attributed to the primary.
- **Fyxer.** The [Fyxer MCP guide](https://support.fyxer.com/article/fyxer-mcp) documents the full MCP at the primary, which the Claude connector uses. The [ChatGPT guide](https://support.fyxer.com/article/connect-fyxer-to-chatgpt) describes the native ChatGPT app as email drafting only. Its release omits the endpoint URL, so the listing is attributed at product level, and the caveat describes the difference.
- **Client and regional alternatives.** Tango's Claude listing uses `https://govcon.dev/mcp`, and Roam Research's uses `https://mcp.roamresearch.com/mcp/claude`. Both returned authentication challenges. Also recorded as alternatives, each returning HTTP 401 with its own protected-resource metadata: the LlamaParse EU endpoint, the nine Zoho Mail regional endpoints (`eu`, `in`, `jp`, `ca`, `com.au`, `uk`, `ae`, `sa`, `sg`) listed by the Claude connector, and ShipBob's labeled sandbox.
- `exactEndpointOnly` is set for the documented roots of Blackbaud, Cube and Process Street. Blackbaud's 401 carries a bare `Bearer` challenge.
- Directory listings are record-level, so listings tied to an alternative route are named in that alternative's description and in the caveat. The Cube ChatGPT listing keeps the supplied `chatgpt.com/apps/…` entry URL. Each ChatGPT release is listed, enabled and from the expected developer (Daily Tarot's developer is Sider). The D&B, LlamaParse, Blackbaud, Cube, Ideals, Fever, Unify, Roam Research, WeTransfer and Fyxer releases omit endpoint URLs. The Daily Tarot, Ample Computer, Wonder, Kuliko AI, Process Street, iubenda and FreshBooks releases name the primary.

## Batch 28 import

GitHub issue [#773](https://github.com/integry/mcptest/issues/773) tracks this import. It builds on batch 27 (`d3c03aeac9ab859a3a4e9f81d082081da2141c56`, PR [#772](https://github.com/integry/mcptest/pull/772)). The catalog grew from 1,125 to 1,155 entries. The 30 candidates were matched first on `directoryListings.id`, then on the normalized primary and alternative URLs. Neither pass found an existing match. Each new record is internal, with the supplied `publisher` listing source, a Streamable HTTP primary, every identified Claude and ChatGPT listing, and a generated monogram logo. Runway (`runway-generation`, runwayml.com media generation) is separate from the existing `runway-team` record; D&B Finance Analytics is separate from `dnb-risk-analytics`; Bigin is separate from `zoho-crm`; and the Meridian Connector for Xero (Pilot) is separate from the Xero-operated `xero` and `xero-connector` records.

### Relevance snapshot

The Claude index retrieved on November 26, 2026 (1,228 records, 1,224 scored) is byte-identical to the [batch 27 ranking snapshot](catalog-batch-27-claude-ranking.tsv) (SHA-256 `7a5c5af3233359f60b32f0b5cba6e96a61f19c8e5e92eb5ec9eadd8d4ee5a9a8`), so scores use it with `Math.round(100 * (1224 - rank) / 1224)` and 1-based ranks. All 22 ranked Claude candidates reproduce the supplied ranks and scores: BoardWise 844 → 31; MindMeister 657 to HighQ 666 → 46; GIS Cloud 668 to CargoAi 678 → 45; Anrok 680, Abency 686, dot. 687 and Meridian 688 → 44. The eight ChatGPT-only records (Calories Club, GSC Wizard, Microsoft Fabric IQ, Runway, Hevy, FantasyBot, Metal, Otter A/B testing) get 50.

```sh
awk -F'\t' '$1 == "connector.ab14fdd2-6e9c-41f5-982b-cb1f02eb5fd8" { print NR, int(100 * (1224 - NR) / 1224 + 0.5) }' \
  docs/catalog-batch-27-claude-ranking.tsv   # BoardWise: 844 31
```

### Existing records

Relevance and primaries are unchanged.

- **ChatGPT routes recorded as alternatives.** Three ChatGPT releases declare their own endpoints, now alternatives whose descriptions name the listing. Each returned HTTP 401 with a Bearer challenge: `vibe-prospecting` (`plugin_asdk_app_6947c583d8308191844af6213ceabe16`, `https://vibeprospecting-gpt.explorium.ai/mcp`, no protected-resource metadata), `speko` (`plugin_asdk_app_6a88aa7070e88191b5825453492c5cf5`, `https://chatgpt.speko.ai/mcp`) and `tldraw` (`plugin_asdk_app_6ab242dbeb5c8191ba5277534ef0c570`, `https://codex-app.tldraw.xyz/mcp`, OAuth, unlike tldraw's anonymous primary).
- **Product-level ChatGPT listings.** The releases for `plaud`, `deel`, `wiley-scholar-gateway`, `brighthire`, `adobe-experience-manager`, `frontify`, `metaview`, `swagger`, `adobe-cja` and `planetscale` omit endpoint URLs; each listing is attributed at product level with a caveat. Each release is enabled and from the expected developer.
- **Wiley Scholar Gateway.** The listing source moves from the Claude directory page to the publisher's [protected-resource metadata](https://connector.scholargateway.ai/.well-known/oauth-protected-resource/v2/mcp), which names the `/v2/mcp` primary as its resource.

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`.
- **BoardWise** completed an anonymous handshake on its shared Supabase deployment (boardwise 1.0.0, stateful MCP 2025-03-26), which the [BoardWise MCP page](https://boardwise.online/mcp-server) documents. Its capability snapshot (14 read-only tools, one MCP App resource) is stored in `src/data/catalogCapabilities.json`; no tool was invoked. The branded `https://boardwise.online/mcp` route initialized the same way with the same 14 tools and is an alternative. The claimed ChatGPT release could not be verified, so BoardWise is Claude-only.
- **Validator fix.** BoardWise first failed as `unexpected_response` because the capability inventory rendered JSON Schema type arrays such as `["string", "null"]` as `null | string` but then rejected that string when it re-checked the stored inventory. `safeType` in `src/utils/capabilityInventory.ts` now accepts its own canonical union form, and `capabilityInventory.test.ts` covers the round trip and rejects non-canonical unions.
- The other 29 returned HTTP 401 and are recorded with `requiresOAuth: true`. For these, the signed-in handshake, transport and tool inventory are unverified; descriptions follow the publisher's documented capabilities and authentication. Addepar's root returned 401 without a `WWW-Authenticate` header; its root protected-resource metadata names the same origin. QuickNode's 401 carried a bare Bearer challenge; QuickNode documents OAuth and an API key sent as a bearer token (`alternativeAuthTypes: bearer-token`). Light documents an `lmcp_` MCP token (`bearer-token`). CargoAi documents an optional `x-api-key` header (`api-key`, optional `requiredHeaders`). Otter documents Bearer API-key and legacy key-in-URL routes besides OAuth at `/mcp`, named in its caveat.
- **Alternatives.** Microsoft Fabric IQ: `https://api.fabric.microsoft.com/v1/mcp/fabriciq`, which [Microsoft Learn](https://learn.microsoft.com/en-us/fabric/iq/connectors/fabric-iq-mcp) documents for private links and which the ChatGPT release declares. Hevy: the root `https://mcp.hevy.com/` that Hevy's docs allow for Claude connectors. FantasyBot: `https://api.fantasybot.ai/claude/mcp`, documented at [fantasybot.ai/mcp/docs](https://www.fantasybot.ai/mcp/docs). Bigin: the seven regional endpoints (`eu`, `in`, `jp`, `ca`, `com.au`, `ae`, `sa`), which share the primary's Claude listing. Each returned HTTP 401 with OAuth protected-resource metadata. Manual setup gives Hevy and FantasyBot no Claude directory attribution.
- `exactEndpointOnly` is set for the documented roots of Addepar and Hubstaff; Hubstaff's root challenged for `hubstaff:read`. Reprise's slashless `/mcp` returned HTTP 307 to the trailing-slash primary.
- The QuickNode listing keeps the supplied `chatgpt.com/apps/quicknode/…` URL, and D&B Finance Analytics keeps `https://chatgpt.com/plugins/dnb-finance-analytics`. Each ChatGPT release is listed, enabled and from the expected developer. The Calories Club, GSC Wizard, Runway, Hevy, FantasyBot, Metal, Otter, Dext and Abency releases name the primary, and Fabric IQ's names the private-link alternative. The Orion, QuickNode, D&B, HighQ, GIS Cloud, Hubstaff and Meridian releases omit endpoint URLs. The D&B and GIS Cloud releases establish product membership only. Reprise, MyCase, CargoAi and AngelList document custom ChatGPT installation only, with no directory listing.

### Queued for later batches

These rows are not imported. Each has a publisher source and internal attribution, and each returned HTTP 401 during anonymous initialization, with a Bearer challenge except Cashfree. Deepnote (`https://deepnote.com/mcp`, ChatGPT `plugin_asdk_app_69fb51f9519081919c1f3e44ea9a5a05`) stays queued per #771. Parqet and Shipt are held after HTTP 403. Pega Blueprint (`connector.c8359a84-9d5c-4c6e-857a-e30ec41abc8b`, rank 853, relevance 30) is queued with publisher source `https://mcp.pega.com/prweb/api/oauth2/v1/.well-known/oauth-protected-resource/service/v1/dcoai/default`. The 24 unlisted, unscored entries are unchanged.

| Rank / relevance | Candidate | Primary | Claude connector | Notes |
| --- | --- | --- | --- | --- |
| 837 / 32 | Schwab Advisor Services | `https://agent.schwabinstitutional.com/mcp` | `connector.135037c6-28e5-43a2-af33-866014d9f449` | Source: protected-resource metadata |
| 838 / 32 | Prefect | `https://prefect.fastmcp.app/mcp` | `connector.a278dc29-a087-4ddd-9fb9-66390bc06543` | Source: PrefectHQ/prefect-mcp-server README |
| 839 / 31 | Ninout | `https://mcp.svy.ooo/mcp` | `connector.d6c4eff2-695f-4696-a10a-9341a1cccd34` | |
| 840 / 31 | Productised | `https://mcp.productised.ai/mcp` | `connector.f9efc548-1533-4b9d-b498-e34727caf3ef` | |
| 842 / 31 | LSEG AI | `https://mcp.lseg.com/` | `connector.1195d151-ccdb-4f4b-bf57-2b4ce425055c` | `exactEndpointOnly`; root has LSE24 tools; analytics manifest and ChatGPT listing stay on `lseg` |
| 843 / 31 | Pi Security | `https://mcp.pi.security/mcp` | `connector.c703ddc2-743d-4677-b37e-4f58476c6a60` | ChatGPT `plugin_asdk_app_6a85ce4e2e20819185c9bc88d5d99503` (product) |
| 845 / 31 | Bolna | `https://mcp.bolna.ai/api/mcp` | `connector.fa067f0c-abcb-4a3c-8228-171a83b2e03a` | Alternative `https://mcp.bolna.ai/api/connector/mcp` (Claude); both 401 |
| 847 / 31 | Cashfree | `https://mcp.cashfree.com/mcp` | `connector.003f921f-d0e6-4dd9-a1c1-38af9bc831d2` | 401 without challenge; publisher documents merchant OAuth |
| 848 / 31 | Zoho CRM tool discovery | `https://crm.zohomcp.com/mcp/message` | `connector.6931befd-bf61-4bf3-92e1-f96c8d2904ac` | Four tools vs `zoho-crm`'s 41, separate OAuth; `zoho-crm` keeps 90; ChatGPT routing unresolved |
| 849 / 31 | Rocket Lawyer | `https://api.rocketlawyer.com/mcp-du/mcp` | `connector.c67ec61e-2669-4917-85f3-88a8c29a9451` | Source: protected-resource metadata |
| 851 / 30 | Valuecase | `https://mcp.valuecase.com/mcp` | `connector.e49222d4-ea6f-4f0a-b7ad-5635bf3bde38` | ChatGPT `plugin_asdk_app_6a4c0124dce4819180dd36a67ad256d4` (product) |
| 852 / 30 | Papermark | `https://mcp.papermark.com/mcp` | `connector.4b0cc0a6-8e58-413f-820e-b00f9c96b7c4` | |
| 854 / 30 | Chatbase | `https://mcp.chatbase.co/api/mcp` | `connector.48ba489e-160f-4965-913b-667cce063da2` | ChatGPT `plugin_asdk_app_6ab2ab7ec7d881919fd92d2a248f4e0f` (product) |
| 855 / 30 | Chamelio | `https://mcp.chamelio.ai/mcp` | `connector.75ba10c2-a62f-4fd3-b2ab-39af1fe9911b` | |

## Batch 29 import

GitHub issue [#778](https://github.com/integry/mcptest/issues/778) tracks this import. It builds on batch 28 (`3332aea1507f22dc1bcabfe6edeba28b5a54ab0a`, PR [#774](https://github.com/integry/mcptest/pull/774)). The catalog grew from 1,155 to 1,185 entries. The 30 candidates were matched first on `directoryListings.id`, then on the normalized primary and alternative URLs. The only hit was the RingCentral Claude plugin (`directoryPlugin.2cc3de0a-bd3d-4a5d-8a54-98097cc05689`), which already belongs to `ringcentral-chat`. Its [manifest](https://github.com/ringcentral/ringex-claude-plugin/blob/7e44d617023d415e377d684e00abc778e6336f07/.mcp.json) bundles the Phone and Chat servers, and the Phone connector, URL and OAuth scopes match no record, so `ringcentral-phone` is new and the plugin listing is attributed to both records. No queued row was needed as a replacement. Each new record is internal, with a Streamable HTTP OAuth primary, every identified Claude and ChatGPT listing, and a generated monogram logo. Kpler uses its `client-directory` page as the listing source. The other 29 use a `publisher` source: a publisher page that names the primary where one exists, otherwise the publisher's protected-resource metadata for that primary. The [capability sources](#batch-29-capability-sources) table lists the publisher reference behind each description. HeyGen (`heygen`, the general video server) is separate from `hyperframes`, and Subtext from `fullstory`.

### Relevance snapshot

Scores use the [batch 29 ranking snapshot](catalog-batch-29-claude-ranking.tsv): the Claude index retrieved on November 27, 2026 (1,228 records, 1,225 scored), sorted by descending popularity score with ties in source order. Its SHA-256 is `5d4590e1065ea0bcb0d37617ac3b3d384ded8337b30f98a704b084881e051fd1`, as the issue specifies. The formula is `Math.round(100 * (1225 - rank) / 1225)` with 1-based ranks. Ranks moved since the batch 27 snapshot, so the newer ranking overrides the older per-row scores in the issue for seven candidates: RingCentral Phone 666 → 46 (was 44), Rockhopper 690 → 44 (was 43), Legora 703 → 43 (was 42), Actively 705 → 42 (was 43), Salesflare 708 → 42 (was 43), isolved 720 → 41 (was 42) and Zacks Data 717 → 41 (was 42). The others reproduce: Subtext 692 → 44; viaNexus vAST 700, Loomi Connect 698 and LILT (`wf.697d125f3c1e1de5f6a6b3f7`) 702 → 43; Fitch Solutions 709, Kpler 710, Clarivate CompuMark 712 and Blackthorn 714 → 42. The 15 ChatGPT-only records get 50.

```sh
awk -F'\t' '$1 == "connector.a9eeae1a-782a-4f7e-9122-feb03857be37" { print NR, int(100 * (1225 - NR) / 1225 + 0.5) }' \
  docs/catalog-batch-29-claude-ranking.tsv   # RingCentral Phone: 666 46
```

### Existing records

- **Score reconciliation.** Every master record with a ranked Claude listing was rechecked against the snapshot. Exactly 82 differ, and each matches the issue's revisions: the 79 grouped master revisions (Netlify 95 to NOS 6) and MindMeister 47, HighQ 45 and Reprise 44 from batch 28. All 82 were applied. Windsor.ai has three Claude listings (ranks 37, 118 and 527) and keeps 96 as the issue directs. Directory memberships, primaries and sources are unchanged.

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`, which here only means the endpoint was reachable. Each returned HTTP 401 without credentials and is recorded with `requiresOAuth: true`, `transport: unknown` and `protocolEra: unknown`. That 401 is the only observed MCP evidence. Signed-in initialization, the transport and the tool, prompt and resource inventories are unverified, so no capability snapshot was added. The `transport` on each catalog record is declared from publisher documentation and directory releases, not observed. Descriptions state only what the publisher references below document. Protected-resource metadata and directory listings are cited for authentication and endpoint provenance only, not for capabilities.
- **Challenges.** Steer Astro returned a bare `Bearer` challenge; its root protected-resource metadata names the primary. Blackthorn returned 401 without `WWW-Authenticate`. Kpler's Claude host challenged with OAuth metadata; the neutral `mcp.kpler.com` returned no HTTP response, so the Claude-specific host and trailing slash are kept. Clarivate's metadata is served from an AWS Bedrock AgentCore gateway.
- **Other sign-in methods.** Deepnote documents a workspace API key sent as a Bearer token, and Blackthorn's [Forge guide](https://forge.blackthorn.io/guide) a static Bearer token (`alternativeAuthTypes: bearer-token`); Blackthorn also documents manual ChatGPT setup only. viaNexus documents an `x-api-key` header (`api-key`, optional `requiredHeaders`). Undermind documents CIMD or a pre-registered client ID with no client secret. Fitch documents support-assisted client registration. Rockhopper's personal access token applies to its local npm package only.
- **Alternatives.** HeyGen: `https://mcp.heygen.com/mcp`, which its ChatGPT release declares; HeyGen documents `/mcp/v1/` for all clients. Higgsfield: `https://openai-mcp.higgsfield.ai/mcp`, declared by its ChatGPT release, with different scopes from the documented primary. Loomi Connect: the `eu`, `uk`, `ca` and `ap` endpoints Bloomreach documents after US. Each returned HTTP 401 with its own protected-resource metadata. The Loomi Claude listing omits a URL and is attributed to the server; the brx partner demo is excluded.
- `exactEndpointOnly` is set for the documented roots of Follow Up Boss and Zacks Data.
- **Listings.** Each ChatGPT release is listed, enabled and from the expected developer; Fitch's developer is Hearst Communications, Fitch Group's parent. The BoldTrail, BoldTrail BackOffice, Follow Up Boss, Mailopoly, Pedra, PrivacyHawk, StatsHawk, Undermind, Werify, freddy, Desktop Commander, Steer Astro, Deepnote and RingCentral Phone releases name the primary; HeyGen's and Higgsfield's name the alternatives. The Actively, Salesflare, Legora and Fitch releases omit endpoint URLs and are attributed at product level; Actively and Salesflare keep the supplied `chatgpt.com/plugins/<slug>` URLs. Desktop Commander's Claude entry is a local extension and is not attributed. LILT enterprise hosts request different scopes, so the `wf.*` listing stays on the primary. The Subtext Claude plugin is attributed with its connector.


<a id="batch-29-capability-sources"></a>

### Capability sources

A follow-up review checked every description and caveat against a direct publisher reference: the publisher's own site, help center, developer docs, official repository or press release. Protected-resource metadata and ChatGPT or Claude listings were not used for capabilities. "Names primary" says whether that reference gives the catalog URL. Where it does not, the URL comes from the directory release and the publisher's protected-resource metadata. Claims the references did not support were removed or reworded.

| Record | Publisher capability reference | Names primary | Revised in the follow-up |
|---|---|---|---|
| `boldtrail` | [Inside Real Estate help: BoldTrail MCP](https://help.insiderealestate.com/en/articles/17589328-boldtrail-connect-to-claude-or-chatgpt-with-boldtrail-mcp) | Yes | Transactions removed: the publisher says the connector "does not … work with transactions", despite the metadata's transaction scopes. Notes, tasks, appointments and email/text drafting are documented. Now the listing source. |
| `boldtrail-backoffice` | [Inside Real Estate press release, Aug 2026](https://boldtrail.com/resources/inside-real-estate-advances-ai-strategy-by-launching-complianceai-and-direct-ai-assistant-integration-with-boldtrail-backoffice/) · [BoldTrail integrations](https://boldtrail.com/integrations/) | No | Checklists and commissions removed; e-signature restated as the publisher's description of offer and paperwork preparation. |
| `follow-up-boss` | [Follow Up Boss MCP App docs](https://docs.followupboss.com/docs/follow-up-boss-mcp-app) | No | Caveat says the docs do not name the endpoint; review-card confirmation and admin-enabled sending added. |
| `mailopoly-inbox` | [Mailopoly MCP](https://www.mailopoly.com/mcp/) · [pricing](https://www.mailopoly.com/pricing/) | Yes | "Only listed in ChatGPT" qualified: Mailopoly says it is in Claude's directory, but the November 27 Claude index has no entry. |
| `pedra` | [Pedra MCP docs](https://pedra.ai/api-documentation/mcp) | Yes | — |
| `privacyhawk` | [Connect PrivacyHawk to Claude](https://support.privacyhawk.com/en/articles/17180161-how-to-connect-privacyhawk-to-claude) · [ChatGPT guide](https://support.privacyhawk.com/en/articles/16892356-how-to-connect-privacyhawk-to-chatgpt) · [FAQ](https://support.privacyhawk.com/en/articles/16892702-faq-privacyhawk-in-chatgpt) | Yes | Documented actions (delete, Do Not Sell, unsubscribe, Privacy Score) and app-only limits (scans, broker removals) added. Now the listing source. |
| `statshawk` | [Client setup](https://www.statshawk.ai/docs/mcp/client-setup) · [tool catalog](https://www.statshawk.ai/docs/mcp/tool-catalog) | Yes | — |
| `undermind` | [Undermind MCP](https://www.undermind.ai/mcp) · [reference](https://www.undermind.ai/mcp/reference) | Yes | Listing source moved from the OAuth reference to the capability page. "Only listed in ChatGPT" qualified as for Mailopoly. |
| `werify` | [Werify](https://werify.app/) · [MCP rate limits](https://werify.app/en/help/mcp-rate-limits) | No | "Attachments" became shared media; "control which chats" became approval-gated capture; approval-gated sending added. |
| `freddy-health` | [Connect Codex](https://freddy.coach/help/connect-codex) · [Connect ChatGPT](https://freddy.coach/help/connect-chatgpt) · [sources](https://freddy.coach/sources) | Yes | — |
| `heygen` | [HeyGen MCP](https://www.heygen.com/model-context-protocol) | Yes | The `/mcp/v1/` URL is documented for manually configured clients, not "every client". |
| `higgsfield` | [Higgsfield help center](https://higgsfield.ai/creator-hub/help-center/integrations/how-do-i-connect-higgsfield-to-ai-agent) | Yes | — |
| `remote-desktop-commander` | [What is Desktop Commander](https://desktopcommander.app/help/getting-started/what-is-desktop-commander) | Yes | Listing source moved from the Gemini setup page to the capability page. |
| `steer-astro` | [Steer Astro in ChatGPT](https://steer.coach/chatgpt/) | No | Caveat cites the ChatGPT page and says it does not name the endpoint. |
| `deepnote` | [Deepnote MCP](https://deepnote.com/docs/deepnote-mcp) | Yes | "Annotated" tools restated as the documented read-only and write tools. |
| `ringcentral-phone` | [RingEX Phone server](https://developers.ringcentral.com/mcp/servers/ringex-phone/) | Yes | "Draft follow-ups" removed: drafting belongs to a separate RingCentral skill. Contact lookup added. |
| `subtext` | [fullstorydev/subtext README](https://github.com/fullstorydev/subtext) · [session skill](https://github.com/fullstorydev/subtext/blob/3aca11bdfae3649c0a05d785d3b4085d26b64120/skills/subtext-session/SKILL.md) | Yes | "DOM" became component trees; session search added. |
| `actively` | [Actively MCP docs](https://app.actively.ai/docs/mcp) | Yes | "Next actions" and "GTM" replaced with the documented strategic recommendations, account activity and skills. |
| `lilt` | [LILT for Claude](https://support.lilt.com/lilt-for-claude-marketplace) · [LILT MCP server](https://lilt.com/products/mcp-server) | Yes | Documented tools (instant and verified translation, job status, credits, downloads) and the separate LILT MCP account added. Now the listing source. |
| `vianexus-vast` | [vAST MCP](https://www.blueskyapi.com/vast/mcp/) · [viaNexus financial data MCP](https://vianexus.com/financial-data-mcp-server/) | Yes | — |
| `loomi-connect` | [Get started with MCP](https://documentation.bloomreach.com/loomi-connect/docs/get-started-with-mcp) | Yes | "Product search" became Discovery search configuration; Data hub and configuration-changing tools added. |
| `rockhopper` | [Rockhopper MCP server](https://www.rockhopper.co/features/mcp-server/) | Yes | Early access by request added. |
| `salesflare` | [Salesflare MCP listing](https://integrations.salesflare.com/listings/model-context-protocol/) · [how-to](https://howto.salesflare.com/en/articles/14432597-how-can-i-use-salesflare-with-chatgpt-or-claude) | Yes | Create and update limited to the documented records; pipelines and tags are lookup only. |
| `fitch-solutions` | [Fitch MCP reference](https://api.fitch.group/mcp-reference) (client-rendered) | Yes | BMI coverage restated as macroeconomic, industry and ESG data; read-only and entitlement scoping added. |
| `blackthorn-beacon` | [Forge guide](https://forge.blackthorn.io/guide) | Yes | Corrected: only deletes need a preview and signed approval, and large email sends need a fresh preview. "Email campaigns" became scheduled emails. Source moved from `/about`, which now redirects. |
| `kpler` | [Kpler AI](https://www.kpler.com/product/commodities/kpler-ai) | No | Caveat cites the product page and says MCP access is by request. The Claude listing stays the listing source. |
| `legora` | [Legora ChatGPT Enterprise announcement](https://legora.com/newsroom/legora-announces-its-plugin-for-chatgpt-enterprise) | No | Caveat records the answer-and-cite scope and the limit to existing customers. |
| `clarivate-compumark` | [CompuMark MCP docs](https://ipone.clarivate.com/trademarks/mcp/docs) | Yes | The page labels the protocol "MCP over SSE". Unauthenticated POST returned 401 and GET returned 400 rather than a legacy SSE stream, so the declared Streamable HTTP transport is kept and marked unverified in the caveat. |
| `isolved` | [isolved connector for Claude](https://www.isolvedhcm.com/ai-analytics/claude) · [press release](https://www.isolvedhcm.com/media-center/press-releases/isolved-connector-for-claude-employee-capabilities) | No | Generic HR and payroll wording replaced with the documented employee self-service actions; read-only pay and benefits and planned admin features noted. |
| `zacks-data` | [Zacks Connect AI](https://ai.zacksdata.com/) | Yes | — |

### Queued for later batches

The batch 28 queue is unchanged except for ranks, rechecked against the batch 29 snapshot. Zoho CRM tool discovery moves to 805 / 34, Schwab Advisor Services to 840 / 31, Papermark to 851 / 31 and Rocket Lawyer to 854 / 30. The other rows keep their relevance: Prefect 839 / 32; LSEG AI 841, Ninout 842, Productised 844, Pi Security 846, Bolna 847 and Cashfree 850 / 31; Valuecase 852, Pega Blueprint 857, Chamelio 859 and Chatbase 860 / 30. Parqet and Shipt stay held after HTTP 403.

## Batch 30 import

GitHub issue [#780](https://github.com/integry/mcptest/issues/780) tracks this import. It builds on batch 29 (`b699d3b4`, PR [#779](https://github.com/integry/mcptest/pull/779)). The catalog grew from 1,186 to 1,216 entries. Master already supports the three fields the import relies on: `directoryListings` (`claude` or `chatgpt`, the directory's own `id` and an HTTPS `url`, with repeated IDs rejected), an integer `relevance` from 0 to 100, and `client-directory` provenance, which must reuse one of the record's listing URLs. The 30 candidates were matched first on `directoryListings.id`, then on normalized primary and alternative URLs; none matched. Perplexity API is separate from `perplexity-computer`, and Zillow's `mcp.zillow.com` is separate from Follow Up Boss on `fub-mcp.zillow.com`. Each new record is internal, with a Streamable HTTP primary, the issue's listings and a generated monogram logo. Three records use `client-directory` sources: Yardi Matrix (its Claude directory page), Zillow (its [Claude directory page](https://claude.com/marketplace/connectors/zillow), which supplies the exact `/api/v2` endpoint that Zillow's publisher guide omits) and Meticulate (OpenAI's public [ChatGPT plugin page](https://openai.com/business/plugins/meticulate/), which is also its directory listing URL). Zillow keeps both its Claude and ChatGPT listings. The other 27 use `publisher` sources; Rox's is the [publisher setup guide](https://www.rox.com/docs/admin-guide/developer-tools-mcp), which names the exact endpoint.

### Relevance snapshot

The Claude index retrieved on November 28, 2026 (1,228 records, 1,225 scored) is byte-identical to the [batch 29 ranking snapshot](catalog-batch-29-claude-ranking.tsv) (SHA-256 `5d4590e1065ea0bcb0d37617ac3b3d384ded8337b30f98a704b084881e051fd1`), so no new snapshot is saved. With `Math.round(100 * (1225 - rank) / 1225)` and 1-based ranks, all nine Claude-ranked candidates reproduce the issue: Crypto.com 213 → 83, Zillow 303 → 75, BrowserStack 485 → 60, Yardi Matrix 498 → 59, Lawstronaut 625 → 49, AgentPhone 711 → 42, pg-aiguide 748 → 39, Nansen 917 → 25 and Tracy AI Interviewer 1050 → 14. The 21 ChatGPT-only records get 50. Existing scores are unchanged except `mak-public-rcic-mcp`, which gets 50.

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`: six negotiated anonymously and yielded capability snapshots, Magnific negotiated but required OAuth for its capability lists, and the other 23 returned HTTP 401 during initialization.
- **Anonymous negotiation.** Crypto.com (stateful MCP 2025-03-26), Zillow and Tracy (stateful 2025-11-25), and Lawstronaut, pg-aiguide and Nansen (stateless 2026-07-28) completed anonymous discovery. Their capability snapshots are in `src/data/catalogCapabilities.json`: Crypto.com 9 tools (complete); Zillow 9 tools and 3 resources; Lawstronaut 18 tools; pg-aiguide 3 tools and 11 prompts; Nansen 43 tools; Tracy 12 tools and 7 prompts. The last five are partial, as the issue expected. No tool was invoked. Magnific's root also negotiated stateless 2026-07-28, but its capability lists required OAuth, so no snapshot was stored and its tool list is unverified.
- **Credentials after discovery.** Only the tool lists are public for Lawstronaut and Nansen. Lawstronaut is `bearer-token` (a paid developer-portal token, with pre-registered OAuth as an alternative). Nansen is `api-key` with the documented `NANSEN-API-KEY` header. Tracy's interview creation needs its OAuth sign-in, so the record is `oauth`.
- **Authentication challenges.** The other 23 (BrowserStack through AgentPhone, in issue order) returned HTTP 401 during initialization and are recorded with `requiresOAuth: true`. Signed-in initialization, transport and tool inventories are unverified, and no snapshot was stored. Parqet returned 401 with a Bearer challenge to the validator's probe but HTTP 403 to a legacy initialize (and to an unversioned hand probe). BrowserStack likewise answered the validator with an OAuth 401 but a hand probe with an nginx 403.
- **Other sign-in methods** (`alternativeAuthTypes: bearer-token`): Chili Piper (scoped API token; OAuth is admin-only), Perplexity API, TubeAlfred, crosswalk, FLORA, WPWriter (`wpw_` key) and AgentPhone.
- **Alternatives.** Magnific `https://mcp.magnific.com/mcp`, Parqet `https://mcp.parqet.com/mcp`, COROS `https://mcpus.coros.com/mcp` and WPWriter `https://mcp.wpwriter.com/` are the routes their ChatGPT releases declare. Nansen's `https://mcp.nansen.ai/ra/connector-curated/mcp` is the OAuth connector route both its listings use; its ChatGPT release omits a URL. Each returned HTTP 401; Magnific's negotiated first and then refused the capability lists.
- `exactEndpointOnly` is set for Zillow (`/api/v2`; the root failed and `/api/v1` returned 404), Magnific, Lawstronaut, pg-aiguide (`/docs`), Parqet, TubeAlfred and crosswalk. TubeAlfred's and crosswalk's `/mcp` paths returned HTTP 405 to initialization.
- **Listings.** All 26 ChatGPT releases read anonymously are listed, enabled and from the expected developer. The TubeAlfred, WPVibe and Nansen releases omit endpoint URLs and are attributed at product level. Zillow's ChatGPT entry is the supplied app-directory connector (`connector_68d579f7b0948191a7da3124a3b560f7`); its release returned HTTP 451 anonymously. Tracy uses the Claude page `tracy-at-qode`, and BrowserStack `mcp-browserstack-com`. The separate Qode release at `tracy.qode.world/mcp` (404) and Yardi Virtuoso's ChatGPT release, which describes a different service, are not attributed.

### Existing records

Queue TODOs `8abc9926-0255-4885-8838-df8497bd345e`, its parent `04b4306b-e00f-4034-bd30-b6a932d8752a` and grandparent `ff14e799-4a20-42ec-9345-51b2c726d117`, and investigation runs `fd1cf26c` and `7dff194b` were reconciled against master. Every queued membership for an existing record that master lacked was appended: 121 listings on 111 records. Each Claude plugin ID and slug was checked against the live plugin index (547 plugins). Each ChatGPT release was read at `chatgpt.com/backend-anon/ps/plugins/<id>`, and all 90 are listed and enabled. Primaries, listing sources, credits and relevance are unchanged, except that `mak-public-rcic-mcp` gets relevance 50 and keeps its community-submission source, which is the MCP Registry entry.

- **ChatGPT listings from the issue:** `mak-public-rcic-mcp`, `fireflies` 94 and `daloopa` 85 (`plugin_connector_*` IDs), `lattice` 86, `imanage-work` 81, `financial-datasets` 76, `third-bridge` 75, `coupler-io` 70, `lightfield` 45, `ironclad` 90, `adobe-cx-coworker` 87, `g2` 82, `tldv` 79 and `lawve-ai` 71. All of these releases omit endpoints and are attributed at product level. `weweb` 48, `anrok` 44 and `rockhopper` 44 name the primary. The queued exact-endpoint matches `abacum` and `coinversa-pulse` (both 57) are also added.
- **Earlier queued ChatGPT listings:** Raygun, Statsig, Alchemy, Descope, Cal.com, Browser Use and Pydantic Logfire, plus the 60 product-level listings from the November 26 queue (Adobe Workfront to WorkOS). Clay carries two: Clay for reps at product level, and `plugin_asdk_app_6aedf6ea2fac819180910f8b98663c77` on its `/public/v0/mcp` route.
- **Earlier queued Claude plugin listings:** 21 from the batch 20 audit (AdisInsight to WorkOS; Mapbox was already attributed), plus LaunchDarkly, Descope, PayPal, scrimba-explain, freee, Make, Mixpanel, Wiley Scholar Gateway, Pydantic Logfire (`wf.69fa2739ef79cf976468536e`) and two Adspirer plugins on `adspirer-ads-performance-marketing-agent`.
- **Route-specific memberships.** Directory listings are record-level, so these routes were added as alternatives, each naming its listing. ChatGPT-declared routes: fal `https://mcp.fal.ai/mcp`, LSEG `…/lfa/mcp/server-ch`, Clay `https://api.clay.com/public/v0/mcp` and Adspirer Social Ads `https://mcp.adspirer-chatgpt.com/social-ads`. Claude-plugin routes: PayPal's sandbox `https://mcp.sandbox.paypal.com/sse`, Scrimba's `https://scrimba.com/mcp/explain` (anonymous handshake), Make's `https://mcp.make.com/claude` and Wiley's `https://connector.scholargateway.ai/mcp`. Each returned HTTP 401 except Scrimba's.
- **Not applied, because the issue limits existing records to memberships:** the queued LaunchDarkly primary swap, the listing-source upgrades (LSEG, Adspirer Social Ads, Wiley Scholar Gateway, Amazon Selling Partner, PandaDoc), the Mixpanel plugin caveat and TinyFish's `?source=claude_plugin` route. The NumbersGame plugin belongs to records that are still queued, and holds (Shutterstock, Zoho CRM, Questrade, Diffit, NOVASOL) stay held.

<a id="batch-30-capability-sources"></a>

### Capability sources

Descriptions and caveats state only what these publisher references document. Protected-resource metadata and directory listings were used for authentication and endpoint provenance only. The exceptions are Yardi Matrix (Yardi's technical guide requires a sign-in) and Meticulate (no publisher MCP page was found), which use `client-directory` sources, follow their directory listings and say so in their caveats. Zillow also uses a `client-directory` source, its Claude directory page, because its publisher guide does not name the `/api/v2` endpoint. The guide remains its capability and setup reference. Meticulate's protected-resource metadata corroborates only its endpoint and OAuth configuration. "Names primary" says whether the reference gives the catalog URL.

| Record | Publisher capability reference | Names primary |
|---|---|---|
| `crypto-com` | [Crypto.com MCP: ChatGPT setup](https://mcp.crypto.com/docs/chatgpt) · [features](https://mcp.crypto.com/docs/features) | Yes |
| `zillow` | [Connect Claude to Zillow](https://www.zillow.com/connect-claude-to-zillow/); endpoint from the [Claude directory page](https://claude.com/marketplace/connectors/zillow) (client directory) | No |
| `magnific` | [Magnific MCP](https://www.magnific.com/ai/docs/magnific-mcp) · [MCP docs](https://docs.magnific.com/modelcontextprotocol.md) | Yes (root) |
| `lawstronaut` | [Lawstronaut-FZCO/lawstronaut-mcp](https://github.com/Lawstronaut-FZCO/lawstronaut-mcp) | Yes |
| `pg-aiguide` | [timescale/pg-aiguide](https://github.com/timescale/pg-aiguide) | Yes |
| `nansen` | [Connecting](https://docs.nansen.ai/mcp/connecting.md) · [overview](https://docs.nansen.ai/mcp/overview.md) | Yes |
| `tracy-ai-interviewer` | [Connect Tracy](https://tracyinterview.ai/connect) | Yes |
| `browserstack` | [Remote MCP server](https://www.browserstack.com/docs/browserstack-mcp-server/get-started/remote-mcp-server) | Yes |
| `yardi-matrix` | [Claude directory page](https://claude.com/marketplace/connectors/yardi-matrix) (client directory) | Yes |
| `parqet` | [Parqet MCP](https://developer.parqet.com/docs/give-ai-portfolio-context-with-the-parqet-mcp) | Yes (root) |
| `chili-piper` | [Chili Piper MCP README](https://github.com/Chili-Piper/mcp-assets/blob/main/mcp-servers/chili-piper/README.md) | Yes |
| `meticulate` | [ChatGPT plugin page](https://openai.com/business/plugins/meticulate/) (client directory); endpoint and OAuth corroborated by [protected-resource metadata](https://brain.meticulate.ai/.well-known/oauth-protected-resource/new-mcp/mcp) | No |
| `responsive` | [Responsive MCP in Copilot Studio](https://help.responsive.io/en-US/responsive/article/monPeZaE-setting-up-responsive-mcp-server-in-copilot-studio) | Yes |
| `rox` | [Rox developer tools: MCP](https://www.rox.com/docs/admin-guide/developer-tools-mcp) | Yes |
| `sentinelx` | [About SentinelX](https://get.sentinelx.app/about) | Yes |
| `sync-labs` | [sync. labs MCP server](https://sync.so/docs/plugins-and-extensions/mcp-server) | Yes |
| `perplexity-api` | [Perplexity MCP server](https://docs.perplexity.ai/docs/getting-started/integrations/mcp-server.md) | Yes |
| `coros` | [COROS official MCP](https://coros.com/us/stories/coros-metrics/mcp-testing) | Yes |
| `tubealfred` | [TubeAlfred hosted MCP URL](https://mcp.tubealfred.com/mcp.md) | Yes (root) |
| `wpvibe` | [WPVibe](https://mcp.wpvibe.ai/) · [tools reference](https://wpvibe.ai/docs/tools-reference/) | Yes |
| `buzzfy` | [Buzzfy MCP](https://buzzfy.co/mcp) | Yes |
| `capacities` | [Capacities MCP](https://docs.capacities.io/developer/model-context-protocol) | Yes |
| `crosswalk` | [crosswalk docs](https://crosswalk.to/docs) | Yes (root, no trailing slash) |
| `flora` | [FLORA MCP](https://flora.ai/mcp) · [authentication](https://docs.flora.ai/mcp/authentication) | Yes |
| `frameo-ai` | [Frameo MCP reference](https://mcp.frameo.ai/docs) | Yes |
| `kittl` | [Kittl MCP connector](https://help.kittl.com/ai-tools/use-the-kittl-mcp-connector/) | Yes |
| `nifty` | [Nifty for ChatGPT](https://docs.nifty.ai/mcp-server/mcp-server/chatgpt) | Yes |
| `synthesia` | [Synthesia MCP](https://developers.synthesia.io/docs/synthesia-mcp) | Yes |
| `wpwriter` | [yaniv-fink/wpwriter-mcp](https://github.com/yaniv-fink/wpwriter-mcp) | Yes (`/mcp`) |
| `agentphone` | [AgentPhone MCP](https://docs.agentphone.ai/mcp) | Yes |

### Queued for later batches

The batch 29 queue is unchanged. The issue defers nine lower-ranked candidates from investigation `bce86dc7-a3ff-4db5-ac09-1725730d205e` to later batches. Global ChatGPT discovery was incomplete (HTTP 451), so no memberships were removed.

## Batch 31 import

GitHub issue [#782](https://github.com/integry/mcptest/issues/782) tracks this import. Its baseline is `3b6bd4de` (after PR [#781](https://github.com/integry/mcptest/pull/781)), and the catalog grows from 1,216 to 1,246 entries. Master already has the fields the import needs: `directoryListings`, an integer `relevance` and `client-directory` provenance. The 30 candidates were matched first on `directoryListings.id`, then on normalized primary and alternative URLs, and none matched an existing record. Jotform App Builder (`jotform-apps`) is a separate server from the combined `jotform` MCP App and `jotform-sign`. Adspirer Search Ads and Adspirer Marketing Analytics are separate from `adspirer-social-ads`. Each new record is internal, with a Streamable HTTP primary, the issue's listings and a generated monogram logo. PDF.net uses a `client-directory` source (its Claude directory page); the other 29 use `publisher` sources. For Guidepoint, Adspirer Search Ads, NetDocuments, Health Data Avatar, Moneytree, MYOB, Adspirer Marketing Analytics, Jus Mundi and Instrumentl, that source is the endpoint's OAuth protected-resource metadata. `exactEndpointOnly` is set on the seven origin-root primaries: Aiera, IBISWorld, PineGap, GoCardless, Jus Mundi, Lukka and Instrumentl.

### Relevance snapshot

The Claude index retrieved on November 28, 2026 (1,228 records, 1,225 scored) is byte-identical to the [batch 29 ranking snapshot](catalog-batch-29-claude-ranking.tsv) (SHA-256 `5d4590e1065ea0bcb0d37617ac3b3d384ded8337b30f98a704b084881e051fd1`), so no new snapshot is saved. Scores use `Math.round(100 * (1225 - rank) / 1225)`, where the rank is the 1-based line number in the snapshot, and reproduce all 29 Claude-ranked values in the issue. Jotform App Builder is on line 423 with the same score (14,334) as line 422, so its line rank gives 65, as the issue says; a shared tie rank would give 66. Sprouts' Claude entry is a workflow ID (`wf.69965ce9f832a543d3b24f92`) ranked like any connector. Draup for Talent is ChatGPT-only and gets 50. Zoho Projects (77) and Zoho Desk (83) keep their scores.

### Validation and endpoint provenance

- All 30 new primaries are `online` in `src/data/catalogValidation.json`. Each returned HTTP 401 to initialization and was recorded as OAuth, so signed-in initialization, transport and tool inventories are unverified and no capability snapshot was stored. Jotform App Builder, PineGap, LZ Virtual Mail and Atlar sent no `WWW-Authenticate` header to a hand probe, but the validator found their OAuth metadata.
- **Other sign-in methods** (`alternativeAuthTypes: bearer-token`): Fiscal.ai (API key), PineGap (`pgap_sk_` key issued by PineGap) and LZ Virtual Mail (Earth Class Mail API key). Unthread's API-key route is a separate alternative. HG Insights' API-key routes and Aiera's `?api_key=` SDK URL are named in caveats only.
- **Anonymous alternatives.** Sprouts' Claude route `https://claude.mcpsprouts.ai/mcp` completed initialization and `tools/list` anonymously (`sprouts-ai-remote-mcp-server` 1.0.0, 22 tools). Revnu's public documentation server `https://revnu.com/api/docs-mcp` did the same with three tools (`search_docs`, `read_page`, `list_pages`). Each inventory is described only on the route where it was observed. No tool was called. The Sprouts Claude listing declares a `workers.dev` host, which is not listed because Sprouts documents only its own hosts.
- **Challenged alternatives** (all HTTP 401):
  - Revnu's full account server `https://revnu.com/api/mcp` (ChatGPT).
  - Fiscal.ai's legacy `https://api.fiscal.ai/mcp/sse`. The Fiscal.ai Claude plugin configures the primary, while the Claude connector and the ChatGPT release use this route.
  - Jotform App Builder's ChatGPT route `…/mcp-jotform-apps-v2`.
  - LZ Virtual Mail's `/readonly`, `/claude` and `/chatgpt` routes.
  - Draup for Talent's ChatGPT route `https://mcp.draup.com/mcp?product-id=4`.
  - Unthread's API-key route `https://api.unthread.io/api/mcp`.
  - NetDocuments' `ca`, `uk`, `de` and `au` regional equivalents of the US primary.
- **PDF.net.** The publisher's setup pages omit the endpoint, and the origin root returned HTTP 404 (`Cannot POST /`). Both directory listings give `/mcp`.
- **Listings.**
  - All 15 `plugin_asdk_app_*` ChatGPT releases were read at `chatgpt.com/backend-anon/ps/plugins/<id>`. They are enabled and come from the expected developers.
  - NetDocuments' template release is `LISTED` but `DISABLED_BY_ADMIN` (`required_app_unavailable`). It is recorded with OpenAI's public plugin page.
  - Six releases omit endpoints and are attributed at product level only: Sprouts, Guidepoint, Aiera, Instrumentl, Patlytics and Unthread.
  - Phoenix and GoCardless have no ChatGPT attribution; it is left unresolved.
  - The Claude plugin memberships `directoryPlugin.af3e1b6a-c403-456e-8c95-14f80dc3bca7` (Fiscal.ai) and `directoryPlugin.c89bf732-963d-4ece-bf41-7fd56254bf06` (Wealthbox) were checked against the live plugin index.
  - Bubble's Claude page is `bubble-mcp`, and Adspirer Marketing Analytics' page is `adspirer-marketing-analytics-attribution`.
  - The global ChatGPT listing returned HTTP 451, so no removals are inferred.

### Existing records

Zoho Projects and Zoho Desk are amended per queue TODO `8abc9926-0255-4885-8838-df8497bd345e`. Their Claude-prefixed primaries, existing listings, relevance and Claude-prefixed regional alternatives are unchanged.

- **Listing source.** Each `listingSource` is upgraded from `client-directory` to `publisher`, using the primary's OAuth protected-resource metadata: [`claude-zohoprojects`](https://claude-zohoprojects.zohomcp.com/.well-known/oauth-protected-resource) and [`claude-zohodesk`](https://claude-zohodesk.zohomcp.com/.well-known/oauth-protected-resource).
- **Second Claude listings.** Each record gets a second Claude listing for the shared, unprefixed route: `connector.97a04d2f-4f35-42d1-9bb1-f823fdfa76d4` (`zohoprojects`) for `https://projects.zohomcp.com/mcp/message`, and `connector.f95cb702-657e-4ff1-8773-c72746294310` (`zohodesk`) for `https://desk.zohomcp.com/mcp/message`. The shared routes' metadata lists 11 scopes for Projects (16 on the primary) and 7 for Desk (24 on the primary).
- **Shared regional alternatives.** Each record gets the US shared route plus `.eu`, `.in`, `.com.au`, `.ca`, `.sa`, `.jp`, `.ae` and `.uk` equivalents. Desk also gets `.sg`. Every one returned HTTP 401 with OAuth metadata, while Projects `.sg` returned HTTP 400 (`Invalid server url.`) and is left out.
- **Unresolved.** Authenticated equivalence of the shared and prefixed routes, and Desk's ChatGPT membership, are unresolved and stated in the caveats.

<a id="batch-31-capability-sources"></a>

### Capability sources

Descriptions and caveats state only what these publisher references document. Protected-resource metadata and directory listings were used for authentication and endpoint provenance only. The exceptions are PDF.net, whose endpoint comes from its directory listings, and Health Data Avatar, whose only publisher reference is a release note. "Names primary" says whether the reference gives the catalog URL.

| Record | Publisher capability reference | Names primary |
|---|---|---|
| `sprouts` | [Sprouts MCP](https://sprouts.ai/mcp) | Yes |
| `revnu` | [Revnu MCP](https://revnu.com/docs/mcp) | Yes |
| `fiscal-ai` | [MCP integration](https://docs.fiscal.ai/docs/guides/mcp-integration) | Yes |
| `guidepoint` | [Guidepoint MCP](https://www.guidepoint.com/mcp/) | No |
| `adspirer-search-ads` | [Search Ads plugin](https://www.adspirer.com/docs/plugins/search-ads) · [Cursor plugin](https://github.com/Adspirer/adspirer-search-ads-cursor-plugin) | Plugin repo only |
| `netdocuments` | [ndConnect](https://www.netdocuments.com/ndconnect) | No |
| `health-data-avatar-hda` | [HDA releases](https://www.healthdataavatar.com/releases) | No |
| `jotform-apps` | [Jotform MCP: App Builder](https://www.jotform.com/developers/mcp/?tab=mcp-app) | Yes |
| `pdf-net` | [pdf.net MCP server](https://pdf.net/mcp-server) (endpoint from the [Claude directory page](https://claude.com/marketplace/connectors/pdf-net)) | No |
| `aiera` | [MCP SDKs](https://rest.aiera.com/docs/mcp-sdks) · [MCP tools](https://rest.aiera.com/docs/mcp-tools) | Yes (root, with `?api_key=`) |
| `ibisworld` | [IBISWorld API: MCP overview](https://api.ibisworld.com/docs/overview-2533077m0) | Yes (root) |
| `eddie-ai` | [Eddie API quickstart](https://www.heyeddie.ai/apidocs/quickstart) · [MCP](https://www.heyeddie.ai/apidocs/mcp) | Yes |
| `pinegap` | [PineGap MCP](https://www.pinegap.ai/docs/mcp) | Yes (root) |
| `phoenix` | [Getting started](https://phoenix.hginsights.com/docs/getting-started) · [MCP tools](https://phoenix.hginsights.com/docs/mcp-tools/overview) | Yes |
| `gocardless` | [GoCardless MCP](https://docs.gocardless.com/docs/developer-resources/mcp) | Yes (root) |
| `moneytree` | [Moneytree MCP docs](https://mcp.getmoneytree.com/docs/) (Japanese) | Yes |
| `digits` | [Digits MCP](https://help.digits.com/business-connections/digits-mcp) | Yes |
| `draup-for-talent` | [Draup and Anthropic](https://draup.com/partners/anthropic) | Screenshot only |
| `lz-virtual-mail` | [Connect to the MCP server](https://reference.earthclassmail.com/v2/mcp/connect/) | Yes |
| `myob` | [Connecting Claude to MYOB](https://www.myob.com/au/support/myob-business/product-account/connecting-claude-to-myob) | No |
| `adspirer-analytics` | [Analytics plugin README](https://github.com/Adspirer/adspirer-analytics-claude-plugin) | Yes |
| `jus-mundi` | [Jus AI MCP server reference](https://jusmundi.notion.site/jus-ai-mcp-reference) | Yes (root) |
| `wealth-com` | [Wealth.com MCP](https://developer.wealth.com/mcp) · [tools](https://developer.wealth.com/mcp/tools) | Yes |
| `lukka-predmar` | [Lukka Prediction Markets README](https://github.com/lukkatech/lukka-mcps/blob/main/docs/lukka-predmar-mcp/README.md) | Yes (no trailing slash) |
| `wealthbox` | [wealthbox-plugin](https://github.com/starburstlabs/wealthbox-plugin) | Yes |
| `instrumentl` | [Instrumentl MCP server](https://help.instrumentl.com/en/articles/17180822-instrumentl-mcp-server) | No |
| `patlytics` | [Patlytics MCP docs](https://mcp.patlytics.ai/docs) | Yes |
| `bubble` | [bubble-for-agents](https://github.com/bubblegroup/bubble-for-agents) · [Bubble MCP manual](https://manual.bubble.io/help-guides/ai/bubble-mcp) | Yes |
| `unthread` | [Unthread MCP](https://docs.unthread.io/docs/unthread-ai/unthread-mcp) | Yes |
| `atlar` | [Atlar MCP](https://docs.atlar.com/docs/mcp) | Yes |

### Queued for later batches

The batch 29 and batch 30 queues are unchanged. Earlier queued additions and corrections, including the queued Zoho CRM hold, stay outside this batch.

## Batch 33 import

The catalog grew from 1,278 to 1,308 records against `c2d06e66`. Matching each supplied directory ID first and then the normalized primary and alternate endpoints found no existing record for the 30 candidates. The additions carry 24 Claude listings, 28 ChatGPT listings and 19 alternative endpoints. SonicJobs Jobs and Careers uses its Claude listing for provenance and Tarotap uses its ChatGPT listing. The other 28 entries use publisher sources. [Tracking issue #788](https://github.com/integry/mcptest/issues/788)

### Endpoint validation

The catalog validator reported all 30 primary URLs online over Streamable HTTP and retained 28 capability inventories. Separate exact-URL probes sent `initialize` with protocol version `2025-11-25`, then `notifications/initialized` and `tools/list` with the negotiated protocol version and session ID when provided. The probes covered all 19 alternatives. They listed tools without running any tool.

| Record | Primary observation | Alternative observation |
| --- | --- | --- |
| `teamwork` | Anonymous initialization succeeded. `tools/list` returned HTTP 401. | |
| `termalin` | Exact initialization with version `2025-11-25` returned an OAuth HTTP 401. The repository validator negotiated MCP `2026-07-28` anonymously without retaining a tool inventory. | The publisher's API-key route `/api/v1/mcp` listed 41 tools anonymously. |
| `sonicjobs-jobs-and-careers` | The verified endpoint is the client-branded hostname. It listed one tool. | |
| `statz-football` | Ten tools. `statz-nfl` has its own catalog entry and endpoint. | |
| `bob-tools` | 13 tools, including `bob_records`. | 13 tools, including `query_records`. |
| `tarotap` | Two tools. | The Claude route lists the same two tools. |
| `govbot-energy-infrastructure` | Five tools. | Six tools, including `find_transmission_lines_in_area`. |
| `govbot-organization-records` | Server name `govbot-records`. | Server name `govbot-records-openai`. Both list the same five tool names. |
| `govbot-tides-terrain` | Server name `govbot-tides-elevation-watersheds`. | Server name `govbot-tides-terrain`. Both list the same six tool names. |
| `govbot-environmental-context` | Server name `govbot-environmental-site-context`. | Server name `govbot-environmental-context`. Both list the same six tool names. |
| Six `iplugin-*` records | Seven tools each. | |

### Existing records

The ranking snapshot reported November 29, 2026 and contained 13,865 unique rows across seven pages. For each catalog ID, take the lowest confirmed 1-based popularity rank and compute `Math.round(100 * (13865 - rank) / 13865)`. Use the snapshot's shared rank for tied popularity values, including ties that cross page boundaries. Excession Labs CVE intelligence is UUID `147dad22-0e40-428d-95bc-32f40de09be8` at rank 7,507, giving 46. Polar has two verified listings, at ranks 1,904 and 3,033, so it gets 86 from rank 1,904. Windsor.ai takes rank 37 from its main connector and rises from 96 to 100. [November 29 ranking API](https://mcptop.com/api/servers/claude?view=popularity&page=1) · [Excession Labs listing and endpoint](https://mcptop.com/server/excession-labs-cve-intelligence) · [Publisher endpoint](https://excessionlabs.ai/cve-intelligence/)

The raw stored-UUID pass reproduced 551 catalog IDs with a different calculated score before endpoint checks. The follow-up also reported 14 explicit missing UUIDs and 127 listed-slug candidates. The queue API still returned HTTP 401, so its candidate lists could not be cross-checked row by row. The counts below come from the public endpoint evidence and the resulting catalog diff against `c2d06e66`. [November 29 queue notes](https://api.gitfix.dev/api/repos/todos/1093db61-60e4-470d-99e6-4dc330f82329) · [Tracking issue #788](https://github.com/integry/mcptest/issues/788)

- For stored Claude IDs, remove the `connector.` prefix and match the literal UUID. For stored workflow connector URLs, check the marketplace slug and workflow ID together and use the UUID from that connector's directory link. Google Drive, Gmail, Google Calendar and Vibe Prospecting resolve this way despite having different slugs in the snapshot. Keep the existing workflow and plugin links.
- Confirm that the marketplace or MCPTop connector detail page identifies the same service and gives a cataloged primary or alternative endpoint. Ignore trailing slashes for matching. For records that allow endpoint variants, use the catalog's normalization for final `/mcp` or `/sse` segments. Retain query strings so a scoped endpoint does not inherit a different route's score. Komoot and Tineo use the neutral aliases already verified in their catalog caveats. LSEG's Claude route identifies the catalog primary in its OAuth protected-resource metadata. [Claude connector index](https://claude.com/marketplace/connectors-plugins)
- To recover missing listings, screen snapshot titles, slugs and publisher hosts for the cataloged service. Require that the UUID on the connector detail page matches the snapshot and that the endpoint resolves uniquely to the catalog record. Append the confirmed Claude UUID and directory URL while preserving other directory links and source provenance. Where a marketplace workflow already links to the ranked UUID, its existing link covers the attribution. This pass applied no name-only or publisher-only matches.

| Confirmed evidence for existing records | Listing matches | Changed scores using this match |
| --- | ---: | ---: |
| Stored UUID | 542 | 538 |
| Listed slug with matching marketplace workflow and UUID | 123 | 120 |
| Marketplace UUID for a stored workflow whose snapshot slug differs | 4 | 1 |
| Missing listing with verified endpoint | 152 | 148 |
| **Deduplicated scores changed** | | **807** |

The full batch has **30 additions, 151 attribution changes and 807 relevance changes** on existing records. The attribution changes append 152 Claude memberships. Across 816 existing records with confirmed matches, 148 changed in both fields, giving 810 distinct existing records changed. Relative to the original PR head `fc424c1a`, there are 151 attribution changes and 806 relevance changes, since that head already set Excession Labs to 46. The 34 existing records with unset relevance and no confirmed score remain unset.

#### Unresolved and ambiguous candidates

The following existing Claude listings were held. A displayed route identifies the candidate endpoint that still needs a match to the cataloged endpoint.

| Catalog ID | Candidate or missing evidence |
| --- | --- |
| `activecampaign` | `activecampaign` · No concrete endpoint in listing |
| `apify` | `6ff8e4c0-eeb2-42ef-a08c-c72f838a9fde` · UUID absent from ranking |
| `blackbaud` | `blackbaud` · Marketplace UUID absent from ranking |
| `cortellis-regulatory-intelligence` | `01fef5a3-baea-4490-8a31-39b119d1d238` · UUID absent from ranking |
| `customer-io` | `customer-io` · No concrete endpoint in listing |
| `datadog` | `datadog` · `https://mcp.datadoghq.com/v1/mcp?toolsets=all,visualizations` |
| `descript` | `descript` · `https://api.descript.com/v2/mcp/claude` |
| `dropbox` | `dropbox` · `https://mcp.dropbox.com/claude_app_mcp` |
| `elevenlabs` | `elevenlabs` · `https://api.elevenlabs.io/v1/mcp-claude-marketplace` |
| `excalidraw` | `excalidraw-app-demo` · `https://mcp.excalidraw.com/mcp` |
| `gusto` | `gusto` · `https://mcp.api.gusto.com/anthropic` |
| `healthex` | `healthex` · Marketplace UUID absent from ranking |
| `hex` | `hex` · No concrete endpoint in listing |
| `hubspot` | `hubspot` · `https://mcp.hubspot.com/anthropic` |
| `klaviyo` | `klaviyo` · `https://mcp.klaviyo.com/mcp?include-mcp-app=true` |
| `loomi-connect` | `loomi-connect` · No concrete endpoint in listing |
| `lusha` | `lusha` · `https://mcp.lusha.com/mcp/claude` |
| `motion-so` | `motion-so` · `https://mcp.motion.so/mcp/anthropic` |
| `pendo` | `pendo` · No concrete endpoint in listing |
| `perplexity-computer` | `perplexity-computer` · `https://www.perplexity.ai/rest/computer/mcp/claude` |
| `plaid-dashboard` | `plaid` · `https://api.dashboard.plaid.com/mcp/sse` |
| `port` | `port-io` · No concrete endpoint in listing |
| `retool` | `retool` · `<customer-org-subdomain>.retool.com/mcp` |
| `salesforce-headless-360` | `salesforce-headless-360` · No concrete endpoint in listing |
| `smartsheet` | `smartsheet` · No concrete endpoint in listing |
| `sprouts` | `sprouts` · `https://sprouts-mcp-server.kartikay-dhar.workers.dev/` |
| `thoughtspot-spotter` | `thoughtspot-spotter` · `https://agent.thoughtspot.app/mcp?api-version=latest` |
| `tiktok-for-business` | `tiktok-for-business` · `https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer-anthropic` |

For missing-listing candidates, leave shared-brand and same-name matches held when the connector points elsewhere or its route cannot be established. The Cloudflare candidate names the bindings server, the DigitalOcean candidate names the combined API, and the Spotify candidate names a Spotify endpoint separate from both Confidence servers. Mapbox's listing is for its main MCP server. The two Trace UUIDs share a snapshot slug, so slug alone cannot distinguish them. The name screening yielded unrelated services for `lianxiaozhi`; its catalog entry stays unchanged.

| Snapshot slug | Catalog IDs held for that candidate | Endpoint reported by listing |
| --- | --- | --- |
| `atlassian` | `atlassian` | `https://mcp.atlassian.com/v2/mcp` |
| `boldtrail` | `boldtrail-backoffice` | `https://api.boldtrail.com/crm/mcp` |
| `boldtrail-backoffice` | `boldtrail` | `https://my.brokermint.com/api/v1/mcp` |
| `citysignal` | `citysignal` | `https://citysignalatl.com/mcp` |
| `cloudflare` | `cloudflare`, `cloudflare-agents-docs`, `cloudflare-ai-gateway`, `cloudflare-audit-logs`, `cloudflare-autorag`, `cloudflare-browser-run`, `cloudflare-casb`, `cloudflare-containers`, `cloudflare-dex`, `cloudflare-docs`, `cloudflare-graphql`, `cloudflare-observability`, `cloudflare-radar`, `cloudflare-workers-builds` | `https://bindings.mcp.cloudflare.com/mcp` |
| `coingecko` | `coingecko` | `https://mcp.coingecko.com/mcp` |
| `commonplace` | `commonplace` | `https://commonplace.study/mcp` |
| `creative-claw` | `creative-claw` | `https://app.creativeclaw.co/mcp/claude` |
| `cv-builder` | `airp-cv-builder` | `https://cv-builder-relay.flodirka.workers.dev/mcp` |
| `digitalocean-mcp` | `digitalocean-apps`, `digitalocean-databases`, `digitalocean-droplets` | `https://mcp.digitalocean.com/mcp` |
| `docusign` | `docusign-developer` | `https://mcp.docusign.com/mcp` |
| `droneclear-thailand` | `droneclear-thailand` | `https://www.droneclearthailand.com/mcp?src=claude` |
| `ebooksdepository` | `ebooksdepository` | `https://ebooksdepository.com/mcp` |
| `elfsight` | `elfsight` | `https://mcp.elfsight.com/mcp` |
| `firecrawl` | `firecrawl` | `https://mcp.firecrawl.dev/v2/mcp-search` |
| `front-admin` | `front` | `https://mcp.frontapp.com/admin-mcp` |
| `getparallel` | `parallel` | `https://api.getparallel.com/mcp` |
| `higgsfield-inc` | `higgsfield` | `https://claude-mcp.higgsfield.ai/mcp` |
| `hunter` | `hunter` | `https://mcp.hunter.io/claude` |
| `hyperframes` | `heygen` | `https://mcp.heygen.com/mcp/hyperframes` |
| `invideo-editor` | `invideo` | `https://mcp-editor.invideo.io/mcp` |
| `kivohub` | `kivohub-legislation` | `https://mcp.kivohub.ai/mcp` |
| `mallary` | `mallary` | `https://mallary.ai/mcp/claude` |
| `mapbox-mcp` | `mapbox-devkit`, `mapbox-docs` | `https://mcp.mapbox.com/mcp` |
| `metal` | `metal-fundraising` | `https://mcp.metal.ai/mcp` |
| `mintlify` | `mintlify-search` | `https://mcp.mintlify.com/` |
| `parallel-search` | `parallel` | `https://search.parallel.ai/mcp` |
| `ratedwithai-accessibility-checker` | `ratedwithai` | `https://ratedwithai.com/api/mcp/claude` |
| `salesforce-headless-360` | `salesforce` | No concrete endpoint in listing |
| `signal-by-stackenhance` | `signal-by-stackenhance` | `https://stackenhance.com/api/mcp` |
| `spotify` | `spotify-confidence-docs`, `spotify-confidence-flags` | `https://mcp-gateway-external-pilot.spotify.net/mcp` |
| `stack-overflow` | `stack-overflow-for-agents` | `https://mcp.stackoverflow.com/` |
| `statz` | `statz-nfl` | `https://statz.ai/mcp` |
| `synthflow` | `synthflow-docs` | `https://mcp.synthflow.ai/mcp` |
| `thoughtspot-spotter` | `thoughtspot-spottercode` | `https://agent.thoughtspot.app/mcp?api-version=latest` |
| `unusual-whales` | `unusual-whales` | `https://mcp.unusualwhales.com/claude` |
| `vercel` | `grep` | `https://mcp.vercel.com/` |
| `wpvibe-ai` | `wpvibe` | `https://mcp.wpvibe.ai/mcp/claude` |
| `xero` | `xero` | `https://mcp.xero.com/mcp` |

The endpoint-verified listings for `boldtrail`, `boldtrail-backoffice`, `elfsight`, `front` and `metal-fundraising` were applied. Their other candidate listings in the table were held.

The follow-up ran the repository validator on the 30 batch primaries and Excession Labs. All 31 reported online at their cataloged URLs. Teamwork and Termalin were classified as OAuth, with the discovery caveats above.

To verify a local copy of the seven ranking pages, concatenate the rows in page order using the columns `id`, `slug`, `rank` and `value`, separated by tabs and terminated with LF. The result has SHA-256 `b5b7ddd4091f558bec4ff4227ec472b8eebc0c2a1614c51e7c55cc210798a180`.

Run this from the repository root to reproduce the addition list, retained tool counts and existing-record changes. Each changed record reports the previous and revised score and any appended memberships. Run `npm run validate-catalog -- --only <id>` to re-probe an individual primary and `npm run validate-catalog-assets` to validate the logo and provenance fields.

```bash
node <<'JS'
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const catalogAt = ref => JSON.parse(execFileSync(
  'git', ['show', `${ref}:src/data/serverCatalog.json`], { maxBuffer: 8 * 1024 * 1024 },
))
const before = catalogAt('c2d06e66')
const originalHead = new Map(catalogAt('fc424c1a').map(row => [row.id, row]))
const after = require('./src/data/serverCatalog.json')
const validation = new Map(require('./src/data/catalogValidation.json').map(row => [row.serverId, row]))
const capabilities = require('./src/data/catalogCapabilities.json')
const previous = new Map(before.map(row => [row.id, row]))
const current = new Map(after.map(row => [row.id, row]))
const added = after.filter(row => !previous.has(row.id))
const changes = []

assert.equal(current.size, after.length)
for (const old of before) {
  const row = current.get(old.id)
  assert.ok(row, old.id)
  const { directoryListings: oldListings = [], relevance: oldScore, ...oldFields } = old
  const { directoryListings: newListings = [], relevance: newScore, ...newFields } = row
  assert.deepEqual(newFields, oldFields, row.id)
  assert.deepEqual(newListings.slice(0, oldListings.length), oldListings, row.id)
  const appended = newListings.slice(oldListings.length)
  for (const listing of appended) {
    assert.equal(listing.directory, 'claude', row.id)
    assert.equal(listing.url, `https://claude.ai/directory/${listing.id}`, row.id)
  }
  if (appended.length || oldScore !== newScore) {
    changes.push({
      id: row.id, appended, oldScore: oldScore ?? null, newScore: newScore ?? null,
    })
  }
}
const totals = {
  additions: added.length,
  attributionChanges: changes.filter(row => row.appended.length).length,
  appendedMemberships: changes.reduce((sum, row) => sum + row.appended.length, 0),
  relevanceChanges: changes.filter(row => row.oldScore !== row.newScore).length,
  relevanceChangesSinceOriginalHead: before.filter(row =>
    current.get(row.id).relevance !== originalHead.get(row.id).relevance).length,
  existingRecordsChanged: changes.length,
  existingRecordsStillUnscored: before.filter(row => current.get(row.id).relevance === undefined).length,
}
assert.deepEqual(totals, {
  additions: 30, attributionChanges: 151, appendedMemberships: 152,
  relevanceChanges: 807, relevanceChangesSinceOriginalHead: 806,
  existingRecordsChanged: 810, existingRecordsStillUnscored: 34,
})
console.log(totals)
for (const change of changes) console.log(JSON.stringify(change))
for (const row of added) {
  assert.deepEqual(row, originalHead.get(row.id), row.id)
  const result = validation.get(row.id)
  assert.equal(result?.status, 'online', row.id)
  assert.equal(result.validatedUrl, row.url, row.id)
  console.log([
    row.id, row.url, row.relevance, result.authType,
    capabilities[row.id]?.tools.observedCount ?? '(no inventory)',
    ...row.directoryListings.map(listing => listing.id),
    ...(row.alternativeEndpoints ?? []).map(endpoint => endpoint.url),
  ].join('\t'))
}
JS
```

## Batch 35 import

The catalog grew from 1,337 to 1,367 records against `1ce213f6`. Current master supports `client-directory` sources, `directoryListings` and `relevance`. Matching each directory ID and then each normalized primary, browser and alternative URL found no existing record for the 30 candidates. The additions carry 10 Claude listings, 29 ChatGPT listings and two alternative endpoints. Eighteen use publisher sources and 12 use their ChatGPT listing. [Tracking issue #803](https://github.com/integry/mcptest/issues/803)

### Endpoint validation

`npm run validate-catalog -- --only <id>` reported all 30 primaries online on December 2, 2026 and retained 27 capability inventories. Separate probes initialized each primary and both alternatives with MCP `2025-06-18`, sent `notifications/initialized`, and listed tools without calling any. The six updated or extended existing records were also revalidated and stayed online with their stored authentication types.

| Record | Observation |
| --- | --- |
| `yamm` | The validator's `server/discover` request with MCP `2026-07-28` returned an OAuth HTTP 401, so the record is stored as OAuth. Initialization with `2025-06-18` or `2025-11-25` succeeded without credentials. A `2025-06-18` session listed five tools. |
| `merch-maker`, `fieldform-sports` | The validator connected but retained no inventory. The direct probes listed 24 and two tools. Merch Maker's tools declare `oauth2`; `shop.products` also declares `noauth`. |
| `hajatek` | The primary listed one `oauth2` tool. `/api/mcp` returned HTTP 401 and `/mcp` redirected to an HTML page. Hajatek's guide gives `/api/chatgpt/mcp` for both clients. MCPTop lists the Claude UUID with that endpoint but without a rank, so the ChatGPT baseline of 50 applies. The guide says the Claude directory release is pending. |
| `advisorworld-reference-data` | 23 tools, matching the Claude endpoint. The ChatGPT release returned HTTP 404. Its attribution comes from the December 2 daily snapshot supplied with the issue, and current availability is unconfirmed. |
| `bota` | The primary and `https://gpjjzrswzd.execute-api.us-east-2.amazonaws.com/mcp` both report v1.1.0 and the same five tool names. The ChatGPT release names the alternative. |
| `ratiolab` | The primary and `https://ratiolab.digital/api/mcp/openai` list the same three calculator tools. The ChatGPT release names the alternative. |
| `merch-maker`, `hajatek`, `bota`, `roboselect360`, `steadyscrape-seo-data` | Anonymous handshakes with advertised OAuth protected-resource metadata, recorded with `alternativeAuthTypes: ["oauth"]`. |

The other 26 ChatGPT releases name the recorded primary. Rula has no ChatGPT listing. Its guide returned HTTP 403 to a plain request but is readable through the Zendesk article API. `fieldform.top/llms.txt` also returned a Cloudflare HTTP 403, so its contents were not rechecked.

### Existing records

Six listings were appended without changing existing sources or listings. The DroneClear listing uses `https://www.droneclearthailand.com/mcp?src=claude`, which returned the same v1.6.0 server and two tools as the catalog primary. Its relevance is 45 (rank 8,052) and ThemeSniffer's is 54 (rank 6,722). The Shortcut, Elfsight, CoCounsel Legal and Contentsquare ChatGPT releases all name the catalog primary.

The MCPTop popularity snapshot is dated December 2, 2026 and has 14,597 unique rows on eight pages. Rows are concatenated in page order with the columns `id`, `slug`, `rank` and `value`, separated by tabs and ending in LF. Their SHA-256 is `0af99660e3ec5a84b50594b0e9bfb374909f5813839960c98c941fada12529a2`. The Claude marketplace page had 1,261 items.

For each stored Claude listing, the UUID was taken from its ID or from the `directoryUrl` of the marketplace item with that `_id`. The best published rank, including ties, gave `Math.round(100 * (14597 - rank) / 14597)`. This produced 283 differences from stored scores. A change was applied only where that listing's marketplace `serverUrl` or MCPTop Connector URL exactly equals a primary, browser or alternative catalog URL, with no normalization.

- **250 applied:** 118 through a marketplace `serverUrl` and 132 through an MCPTop detail page. The [evidence table](catalog-batch-35-relevance-evidence.tsv) gives each record's old and new score, rank, UUID, slug and matched endpoint.
- **33 held:** listed below. Their scores are unchanged, as are entries without new adoption evidence.

| Catalog ID | Stored → calculated | Rank | Listing endpoint |
| --- | ---: | ---: | --- |
| `activecampaign` | 73 → 98 | 350 | No concrete endpoint in listing |
| `apify` | 65 → 91 | 1,329 | `https://mcp.apify.com/?tools=…&client=claude` |
| `customer-io` | 81 → 98 | 236 | No concrete endpoint in listing |
| `dashthis` | 90 → 91 | 1,373 | `https://mcp.dashthis.com/` |
| `datadog` | 97 → 100 | 37 | `https://mcp.datadoghq.com/v1/mcp?toolsets=all,visualizations` |
| `descope` | 89 → 90 | 1,492 | `https://mcp.descope.com/` |
| `descript` | 92 → 99 | 94 | `https://api.descript.com/v2/mcp/claude` |
| `dropbox` | 96 → 100 | 48 | `https://mcp.dropbox.com/claude_app_mcp` |
| `elevenlabs` | 98 → 100 | 26 | `https://api.elevenlabs.io/v1/mcp-claude-marketplace` |
| `excalidraw` | 93 → 99 | 81 | `https://mcp.excalidraw.com/mcp` |
| `feedhive` | 80 → 81 | 2,769 | `https://mcp.feedhive.com/` |
| `gameanalytics` | 89 → 90 | 1,458 | `https://mcp.docs.gameanalytics.com/` |
| `gusto` | 80 → 98 | 254 | `https://mcp.api.gusto.com/anthropic` |
| `hex` | 85 → 99 | 199 | No concrete endpoint in listing |
| `hovercode` | 80 → 81 | 2,715 | `https://hovercode.com/mcp` |
| `hubspot` | 99 → 100 | 10 | `https://mcp.hubspot.com/anthropic` |
| `klaviyo` | 93 → 99 | 91 | `https://mcp.klaviyo.com/mcp?include-mcp-app=true` |
| `loomi-connect` | 43 → 94 | 916 | No concrete endpoint in listing |
| `lseg` | 98 → 99 | 211 | `https://api.analytics.lseg.com/lfa/mcp/server-cl` |
| `lusha` | 92 → 99 | 105 | `https://mcp.lusha.com/mcp/claude` |
| `motion-so` | 78 → 98 | 279 | `https://mcp.motion.so/mcp/anthropic` |
| `pendo` | 90 → 99 | 128 | No concrete endpoint in listing |
| `perplexity-computer` | 92 → 99 | 93 | `https://www.perplexity.ai/rest/computer/mcp/claude` |
| `plaid-dashboard` | 63 → 97 | 509 | `https://api.dashboard.plaid.com/mcp/sse` |
| `port` | 60 → 96 | 580 | No concrete endpoint in listing |
| `productboard` | 97 → 98 | 356 | `https://mcp.productboard.com/` |
| `replo` | 88 → 89 | 1,646 | `https://api.replo.app/v1/mcp` |
| `retool` | 63 → 97 | 509 | `<customer-org-subdomain>.retool.com/mcp` |
| `salesforce-headless-360` | 98 → 100 | 27 | No concrete endpoint in listing |
| `smartsheet` | 95 → 100 | 61 | No concrete endpoint in listing |
| `sprouts` | 50 → 95 | 760 | `https://sprouts-mcp-server.kartikay-dhar.workers.dev/` |
| `thoughtspot-spotter` | 61 → 96 | 548 | `https://agent.thoughtspot.app/mcp?api-version=latest` |
| `tiktok-for-business` | 92 → 99 | 99 | `https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer-anthropic` |

Melio stays deferred on the validator's HTTP 403. Euromonitor Passport and IDC Quanta stay in the later OAuth queue.

Run this from the repository root to reproduce the changes. It checks the catalog diff against the evidence table and, while MCPTop still serves the December 2 snapshot, the ranks. Compare the `marketplace` rows with the [marketplace](https://claude.com/marketplace/connectors-plugins) and the `mcptop-page` rows with `https://mcptop.com/server/<slug>`.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const before = JSON.parse(execFileSync('git', ['show', '1ce213f6:src/data/serverCatalog.json'], { maxBuffer: 2 ** 24 }))
const after = JSON.parse(readFileSync('src/data/serverCatalog.json', 'utf8'))
const current = new Map(after.map(row => [row.id, row]))
const evidence = readFileSync('docs/catalog-batch-35-relevance-evidence.tsv', 'utf8').trim().split('\n').slice(1).map(line => line.split('\t'))
const ranks = new Map()
for (let page = 1; page <= 8; page++) {
  const body = await (await fetch(`https://mcptop.com/api/servers/claude?view=popularity&page=${page}`)).json()
  if (body.date !== '2026-12-02') { ranks.clear(); console.log(`MCPTop now serves ${body.date}; skipping ranks`); break }
  for (const row of body.rows) ranks.set(row.id, row.rank)
}
const expected = new Map([['droneclear-thailand', 45], ['themesniffer', 54]])
for (const [id, , score, rank, uuid, , endpoint] of evidence) {
  const row = current.get(id)
  const urls = [row.url, row.browserUrl, ...(row.alternativeEndpoints ?? []).map(item => item.url)]
  assert.ok(urls.includes(endpoint), id)
  assert.equal(Math.round(100 * (14597 - Number(rank)) / 14597), Number(score), id)
  if (ranks.size) assert.equal(ranks.get(uuid), Number(rank), id)
  expected.set(id, Number(score))
}
let appended = 0
for (const old of before) {
  const { relevance: oldScore, directoryListings: oldListings = [], ...oldRest } = old
  const { relevance: score, directoryListings: listings = [], ...rest } = current.get(old.id)
  assert.deepEqual(rest, oldRest, old.id)
  assert.deepEqual(listings.slice(0, oldListings.length), oldListings, old.id)
  appended += listings.length - oldListings.length
  assert.equal(score, expected.get(old.id) ?? oldScore, old.id)
}
assert.deepEqual([evidence.length, appended, after.length - before.length], [250, 6, 30])
console.log('Batch 35 reproduced')
JS
```

## Batch 36 import

The catalog grew from 1,369 to 1,399 records against `2826c4a1`. The issue compared with `f3a9a009` (1,368 records, expected result 1,398); the Quote.Trade submission merged in between accounts for the difference. Current master supports `client-directory` sources, `directoryListings` and `relevance`. Matching each directory ID and then each normalized primary, browser and alternative URL found no existing record for the 30 candidates. The additions carry 30 Claude listings, 17 ChatGPT listings and one alternative endpoint. Twenty-eight use publisher sources and two use their Claude listing. [Tracking issue #806](https://github.com/integry/mcptest/issues/806)

### Endpoint validation

`npm run validate-catalog -- --only <id>` reported all 30 primaries online on December 3, 2026 and retained 22 capability inventories. Separate probes initialized each primary with MCP `2025-06-18`, sent `notifications/initialized`, and listed tools without calling any; all 30 succeeded without credentials. The eight extended records were also revalidated and stayed online with their stored authentication types.

| Record | Observation |
| --- | --- |
| `omie`, `tripsy`, `seocrawl-ai`, `memoryplugin`, `dataslayer`, `coffee-and-contracts` | The validator's MCP `2026-07-28` request received an OAuth HTTP 401, so the records are stored as OAuth. MCP `2025-06-18` sessions listed 7, 54, 108, 15, 16 and 23 tools. |
| `rankedin` | The validator received a bearer HTTP 401 without OAuth metadata. A `2025-06-18` session listed seven tools. RankedIn documents OAuth for its Claude connector, recorded as an alternative. Both directories list it as LinkedIn Career Intelligence. |
| `dex-personal-crm` | The validator connected but retained no inventory. The direct probe listed 79 tools. |
| `have-i-been-pwned` | Public catalog tools declare `noauth`. Account, domain and stealer-log tools declare `oauth2`. |
| `resumenext-resume-skills` | The Claude primary and `https://skills.resumenext.io/api/chatgpt/resume-skills/mcp` report the same server and two tools. The ChatGPT release names the alternative. `/api/resume-skills/mcp`, `/api/claude/mcp` and `/api/mcp` returned HTTP 404; POST to `/mcp` returned HTTP 405. |
| `levels-fyi` | The ChatGPT release names `https://mcp.levels.fyi/?client=openai-plugin`, the neutral root with a client query. Both listed the same number of tools (30). |
| `mathify-claude` | `/mcp/claude` listed `get_mathify_animation` and `mathify_math_assistant`. The ChatGPT server at `/mcp` listed only the first, so its listing is omitted. |
| `vivideo-prompt-generator` | Two prompt tools. The ChatGPT listing is omitted because the issue records a different inventory. |
| `partnership-leaders-research` | The [cross-listing guide](https://partnershipleaders.com/post/partnership-leaders-research-setup-instructions/) covers Claude and ChatGPT. |

All 30 MCPTop detail pages name the recorded primary, and all 30 supplied scores match the snapshot below. All 17 ChatGPT listings are enabled and listed. The ones that expose an endpoint in their release name the recorded primary, except ResumeNext and Levels.fyi as described above and Keyword Tool, whose release gives its guide URL. The releases for `rankedin`, `partnership-leaders-research`, `tripsy`, `seocrawl-ai`, `tipranks-financial-data`, `dex-personal-crm` and `dataslayer` expose none. The publisher pages for `streamline-icons` (HTTP 429) and `memoryplugin` (HTTP 403) could not be rechecked. The Workable guide returned HTTP 403 but its Zendesk API copy names the primary.

### Capability inventories

`src/data/workerCatalogCapabilities.json` is byte-for-byte the output of `scripts/worker-capabilities.cjs` for the full `src/data/catalogCapabilities.json`. Against `2826c4a1`, the full file adds 22 inventories and refreshes `boim`, `expenseos` and `kivohub-legislation`; it removes none. All 596 inventories pass `validateCapabilityInventory`.

The projection applies no limit. It keeps each retained tool, resource and prompt name in order with `observedCount` and `retainedCount`, plus `observedAt` and `authentication`. It drops descriptions, arguments, `outputSchema`, status, omission and pagination fields, provenance and resource templates. Consumers therefore report the observed total while names cover only retained items.

The full file does not store JSON Schemas either. `src/utils/capabilityInventory.ts` keeps top-level argument names, simple types, descriptions and required flags, plus whether a tool declares an output schema. Nested properties, enums and other keywords are not kept. Its limits are 100 items and 32,000 bytes per section, 96,000 bytes per inventory, 32 arguments per item, and 600-character descriptions. A section is `partial` when anything was omitted or sanitized, so `partial` can occur with `omittedCount` 0.

On December 3, 2026, fresh anonymous listings reproduced every section of all 25 inventories exactly. Six sections omit items:

| Section | Observed | Retained | Cause |
| --- | ---: | ---: | --- |
| `answerthis` tools | 68 | 46 | 32,000-byte limit: 31,548 bytes retained, 32,210 with the next tool |
| `cometchat` tools | 54 | 45 | 32,000-byte limit: 31,071 retained, 32,021 with the next |
| `scholar-feed` tools | 27 | 24 | 32,000-byte limit: 24,932 retained, 32,132 with the next |
| `tipranks-financial-data` tools | 71 | 38 | 32,000-byte limit: 31,763 retained, 32,548 with the next |
| `have-i-been-pwned` resources | 1,064 | 100 | 100-item limit |
| `streamline-icons` resources | 8 | 1 | Seven names are `skill://` URIs, which the sanitizer rejects |

Byte counts use the section's final metadata. The other sections omit nothing. Run this from the repository root after `npm ci`, on a supported Node.js version (24.15+ within 24.x, or 26+). With `LIVE=1` it also lists (never calls) tools on the 25 servers; leave it unset to check only the stored files.

```bash
LIVE=1 node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(`${process.cwd()}/scripts/validate-catalog.js`)
const worker = require('./worker-capabilities.cjs')
const { createCapabilityInventory, validateCapabilityInventory } = await import(`${process.cwd()}/src/utils/capabilityInventory.ts`)
const methods = { 'tools/list': 'tools', 'resources/list': 'resources', 'resources/templates/list': 'resourceTemplates', 'prompts/list': 'prompts' }
const sections = Object.values(methods)
const base = JSON.parse(execFileSync('git', ['show', '2826c4a1:src/data/catalogCapabilities.json'], { maxBuffer: 2 ** 25 }))
const full = JSON.parse(readFileSync(worker.capabilitiesPath, 'utf8'))
const stored = readFileSync(worker.workerCapabilitiesPath, 'utf8')
assert.equal(stored, worker.serializeWorkerCapabilities(full))
const slim = JSON.parse(stored)
for (const [id, inventory] of Object.entries(full)) {
  validateCapabilityInventory(inventory)
  for (const key of ['tools', 'resources', 'prompts']) {
    assert.deepEqual(slim[id][key], { observedCount: inventory[key].observedCount, retainedCount: inventory[key].retainedCount, items: inventory[key].items.map(({ name }) => ({ name })) }, id)
  }
}
const changed = Object.keys(full).filter(id => JSON.stringify(full[id]) !== JSON.stringify(base[id]))
const omitted = changed.flatMap(id => sections.filter(key => full[id][key].omittedCount).map(key => `${id} ${key} ${full[id][key].observedCount}/${full[id][key].retainedCount}`))
console.log({ inventories: Object.keys(full).length, added: changed.filter(id => !base[id]).length, refreshed: changed.filter(id => base[id]), removed: Object.keys(base).filter(id => !full[id]).length, omitted })
if (!process.env.LIVE) process.exit()
const { Client, StreamableHTTPClientTransport } = require('@modelcontextprotocol/client')
const { discoverPublicInventory } = require('./validate-catalog.js')
const size = value => Buffer.byteLength(JSON.stringify(value))
const check = async id => {
  const endpoint = full[id].provenance.testedEndpoint
  const client = new Client({ name: 'mcptest-catalog-validator', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(endpoint)), { timeout: 20_000 })
  const raw = {}
  const request = async (call, ...rest) => {
    const page = await client.request(call, ...rest)
    ;(raw[methods[call.method]] ??= []).push(...(page?.[methods[call.method]] ?? []))
    return page
  }
  const live = await discoverPublicInventory({ request }, endpoint, 20_000)
  console.log(id, sections.map(key => `${key}:${live && JSON.stringify(live[key]) === JSON.stringify(full[id][key]) ? 'same' : 'DIFFERENT'}`).join(' '))
  for (const key of live ? sections.filter(name => live[name].omittedCount) : []) {
    const items = raw[key].map(value => createCapabilityInventory({
      testedEndpoint: endpoint, route: 'direct', authentication: 'unauthenticated', discovered: { [key]: [value] },
      statuses: Object.fromEntries(sections.map(name => [name, 'complete'])),
    })[key].items[0])
    const safe = [...new Map(items.filter(Boolean).reverse().map(value => [value.name.toLowerCase(), value])).values()].sort((a, b) => a.name.localeCompare(b.name, 'en-US'))
    const next = live[key].retainedCount + 1
    console.log(`  ${key}`, { observed: items.length, rejected: items.filter(value => !value).length, unique: safe.length, retained: next - 1, bytes: size(live[key]), bytesWithNext: next <= Math.min(safe.length, 100) ? size({ ...live[key], items: safe.slice(0, next) }) : null })
  }
}
await Promise.all(changed.map(id => check(id).catch(error => console.log(id, 'ERROR', error.message))))
process.exit()
JS
```

### Existing records

Eight listings were appended without changing existing listings or sources.

| Record | Listing | Relevance | Evidence |
| --- | --- | ---: | --- |
| `boim` | Claude | 71 | Rank 4,345; MCPTop names `https://boim.io/api/mcp`. |
| `kivohub-legislation` | Claude | 73 | Rank 4,034; MCPTop names `https://leis.kivohub.ai/mcp`. |
| `expenseos` | Claude, as PuraFi Expenses | 85 | Rank 2,180; MCPTop names `https://mcp.purafi.ai/mcp`. |
| `vapi` | Claude | 50 | Unranked. The ID is absent from the MCPTop snapshot and the marketplace page, and the Claude directory page returned HTTP 403, so the mapping is recorded as supplied in the issue. |
| `flickdirect` | ChatGPT | 50 (was 60) | The release names `https://connect.flickdirect.com/mcp`. ChatGPT usage totals are private. |
| `vianexus-vast` | ChatGPT | 94 | The release names `https://vast.blueskyapi.com/vianexus/mcp`. |
| `scribe-capture` | ChatGPT | 96 | The release names the combined alternative `https://mcp.scribe.com/mcp`. |
| `pocketsmith-complete-access` | Claude | 97 | MCPTop names the read-only alternative. Its own rank (2,312) does not affect the Complete Access score. |

The MCPTop popularity snapshot is dated December 3, 2026 and has 14,930 unique rows on eight pages. Applying the batch 35 method, `Math.round(100 * (14930 - rank) / 14930)`, reproduced all 117 supplied scores. The rows, serialized as in batch 35, have SHA-256 `d166662eee06f96915cd9ccbc5bb39c4de792fc8499d44e47b38309c24dd1f01`.

Each endpoint below exactly equals a primary, browser or alternative catalog URL, with no normalization. The [evidence table](catalog-batch-36-relevance-evidence.tsv) gives each old and new score, rank, UUID, slug, matched endpoint and source.

- **59 `marketplace` rows:** the marketplace item has the stored listing ID as its `_id`, the row's UUID in its `directoryUrl`, and the matched endpoint as its `serverUrl`.
- **58 `mcptop-page` rows, including Hajatek (50 → 8):** the stored Claude listing ID is the row's UUID. That UUID has no marketplace item, so there is no `serverUrl`; the MCPTop detail page contains the UUID and gives the matched endpoint as its Connector URL. The import labelled these rows `marketplace` with endpoint `None`. The pages were read on December 3, 2026, after that import.

#### External evidence audit

On December 4, 2026 all 117 rows were checked again against the external sources, which are cited per row in the table:

| Column | Meaning |
| --- | --- |
| `rank_source` | MCPTop page whose embedded, dated popularity history (up to 90 days) gives the December 3 rank. |
| `endpoint_source` | For `marketplace` rows, the Wayback capture of the Claude marketplace from 2026-12-03 06:49:55 UTC; otherwise the MCPTop page. |
| `publisher_source` | Publisher page, repository or publisher-submitted registry record checked for the endpoint. |
| `publisher_check` | `exact`: the source contains the exact URL. `root-slash`: it contains the URL without the final slash of an empty path. `not-found`: none of the publisher sources tried served the URL. `blocked-http-403`: the source refused the request. |
| `uuid_source` | `marketplace`: a first-party listing ties the UUID to the endpoint. `mcptop-only`: no marketplace item exists and only MCPTop publicly ties them. |

Results:

- **Ranks:** all 117 page histories give the recorded December 3 rank, and each December 4 API rank plus its `rankDelta1d` gives the same value. All 117 pages stated a total of 14,930, so all scores reproduce. The API had moved to December 4 (15,233 rows) and takes no date, so the December 3 total and the full-snapshot SHA-256 above can no longer be reproduced from it. The page totals will roll over too; no archived copy of them was found.
- **Marketplace endpoints:** all 59 match exactly in both the archived and live pages. Publisher sources repeat 47 exactly and three (`gocardless`, `loops`, `reclaim-ai`) without the final slash.
- **Marketplace rows without publisher confirmation (9):** `advisorworld-reference-data`, `chargebee`, `fitch-solutions`, `kpler`, `military-veteran-family-assistant` and `orion-advisor-solutions` are `not-found`. `cube-software`, `rula` and `triple-whale` are `blocked-http-403`. These rest on the marketplace `serverUrl`.
- **MCPTop rows:** all 58 Connector URLs match, and all 58 have publisher evidence for the endpoint: 57 exact and `teamwork` without the final slash. You.com's documentation returned HTTP 403, so its row cites the publisher's repository README.
- **Limit of the 58:** the publisher sources do not name the Claude UUID, the 58 UUIDs are absent from the archived and live marketplace pages, a sampled Claude directory page returned HTTP 403, and `api.anthropic.com/mcp-registry/v0/servers` returned no records. Hence they are marked `mcptop-only`: first-party confirmation of the UUID-to-endpoint link could not be obtained.
- **MCPTop and marketplace rows:** the pages repeat 55 exactly, differ by the final slash for `gocardless` and `reclaim-ai`, and no longer show a Connector URL for `attentive` and `chargebee`.

No row lacks public endpoint evidence, and no score changed.

Run this from the repository root. It checks the recorded rank, both endpoint sources and every `exact` or `root-slash` publisher source. Live pages can change, MCPTop drops history after 90 days, and publishers may rate-limit; failures are listed rather than skipped.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const before = new Map(JSON.parse(execFileSync('git', ['show', '2826c4a1:src/data/serverCatalog.json'], { maxBuffer: 2 ** 24 })).map(row => [row.id, row]))
const after = new Map(JSON.parse(readFileSync('src/data/serverCatalog.json', 'utf8')).map(row => [row.id, row]))
const [header, ...lines] = readFileSync('docs/catalog-batch-36-relevance-evidence.tsv', 'utf8').trim().split('\n').map(line => line.split('\t'))
const rows = lines.map(line => Object.fromEntries(header.map((name, index) => [name, line[index]])))
const cache = new Map()
const get = url => {
  if (!cache.has(url)) cache.set(url, (async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) })
        if (response.ok) return await response.text()
        throw new Error(`HTTP ${response.status}`)
      } catch (error) {
        if (attempt === 3) throw new Error(`${url}: ${error.message}`)
        await new Promise(resolve => setTimeout(resolve, 2000 * attempt))
      }
    }
  })())
  return cache.get(url)
}
const flight = html => [...html.matchAll(/self\.__next_f\.push\((\[1,"(?:\\.|[^"\\])*"\])\)/g)].map(match => JSON.parse(match[1])[1]).join('')
const item = (market, uuid) => {
  const at = market.indexOf(`"directoryUrl":"https://claude.ai/directory/${uuid}"`)
  if (at < 0) return undefined
  const text = market.slice(market.lastIndexOf('{"_id":"', at), at)
  return { id: text.match(/"_id":"([^"]+)"/)[1], url: text.match(/"serverUrl":"([^"]+)"/)?.[1] }
}
const unescape = text => text.replaceAll('\\/', '/').replaceAll('&amp;', '&').replaceAll('&#x2F;', '/').replaceAll('&#47;', '/')
const names = (text, url) => new RegExp(url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w/?&=.-]*[\\w/?=])').test(unescape(text))
const archive = rows.find(row => row.evidence === 'marketplace').endpoint_source
const markets = [flight(await get(archive)), flight(await get('https://claude.com/marketplace/connectors-plugins'))]
const counts = {}
const failures = []
const check = async (id, name, run) => {
  try { await run() } catch (error) { failures.push(`${id} ${name}: ${error.message.split('\n')[0]}`) }
}
for (const row of rows) {
  const { catalog_id: id, claude_uuid: uuid, matched_endpoint: endpoint, evidence, publisher_check: status } = row
  const record = after.get(id)
  const claude = record.directoryListings.filter(listing => listing.directory === 'claude').map(listing => listing.id)
  await check(id, 'catalog', () => {
    assert.deepEqual([before.get(id).relevance, record.relevance], [Number(row.old), Number(row.new)])
    assert.equal(Math.round(100 * (14930 - Number(row.rank)) / 14930), Number(row.new))
    assert.ok([record.url, record.browserUrl, ...(record.alternativeEndpoints ?? []).map(entry => entry.url)].includes(endpoint))
  })
  await check(id, 'rank', async () => {
    const page = await get(row.rank_source)
    const panel = flight(page).match(/"label":"Rank by popularity","value":.*?"trace":(\[[^\]]*\]).*?"dates":(\[[^\]]*\])/)
    assert.equal(JSON.parse(panel[1])[JSON.parse(panel[2]).indexOf('2026-12-03')], Number(row.rank))
    assert.ok(page.includes(uuid))
  })
  for (const market of markets) await check(id, 'marketplace', () => {
    const listed = item(market, uuid)
    if (evidence !== 'marketplace') return assert.equal(listed, undefined)
    assert.ok(claude.includes(listed.id))
    assert.equal(listed.url, endpoint)
  })
  if (evidence === 'mcptop-page') await check(id, 'connector', async () => {
    assert.ok(claude.includes(uuid))
    assert.equal((await get(row.endpoint_source)).match(/Connector URL<\/dt><dd[^>]*><span[^>]*>([^<]*)</)?.[1].replaceAll('&amp;', '&'), endpoint)
  })
  if (status === 'exact' || status === 'root-slash') await check(id, 'publisher', async () => {
    const found = names(await get(row.publisher_source), status === 'exact' ? endpoint : endpoint.replace(/\/$/, ''))
    assert.ok(found, `${row.publisher_source} does not name ${endpoint}`)
  })
  const key = `${evidence} ${status} ${row.uuid_source}`
  counts[key] = (counts[key] ?? 0) + 1
}
console.log(counts)
console.log(failures.length ? failures.join('\n') : 'Batch 36 external evidence reproduced')
process.exitCode = failures.length ? 1 : 0
JS
```

The 35 unconfirmed revisions and 27 unscored records in the issue are outside this update. Galaxus awaits its ChatGPT directory ID. Melio, Euromonitor Passport and IDC Quanta remain deferred.

## Batch 37 import

The catalog grew from 1,407 to 1,437 records against `13ca86ec`. All 30 candidates are internal additions with `publisher` sources. Matching each directory ID (with any `connector.` prefix stripped) and then each normalized primary, browser and alternative URL found no existing record. Tarotap, Termalin, draw.io, SonicJobs, Teamwork and Seats.aero were already listed and were not re-added. New Claude connector listings use the marketplace `_id` form `connector.<UUID>` with the `https://claude.ai/directory/<UUID>` page. [Tracking issue #831](https://github.com/integry/mcptest/issues/831)

### Endpoint validation

`npm run validate-catalog -- --only <id>` reported all 30 primaries online on December 10, 2026:

| Records | Observation |
| --- | --- |
| `xlsx-formula-checker`, `blen-clinicaltrials-explorer` | Anonymous handshake and tool list; no authentication advertised. |
| `linkly`, `speakcad-slicer` and the ten ValuEdge servers | Anonymous handshake and tool list, with OAuth authorization servers advertised. They are stored as `none` with `oauth` as an alternative; the caveats say which tools need a sign-in. Authenticated tool calls are unverified. |
| The 16 servers in section B | HTTP 401 with OAuth protected-resource metadata. The signed-in handshakes and tool lists are unverified, as each record's caveat says. The Typeform EU alternative and the Higgsfield Claude route returned the same kind of challenge. |

The eight extended records (`vapi`, `feedhive`, `valuedge`, `menloinsurance`, `adspirer-search-ads`, `adspirer-social-ads`, `citellm`, `higgsfield`) were revalidated and stayed online with their stored authentication types. MCPTop names the recorded primary for every new Claude listing; for `tableau-cloud` and `pappers-france` it shows the origin with a final slash. Expensify, Linkly and Zendesk listings also appear in the Claude marketplace with the same `serverUrl`. The marketplace plugin pages for Linkly, Tableau, GitBook, both Adspirer plugins and CiteLLM load, but they do not expose plugin IDs, so the `directoryPlugin.*` IDs are recorded as supplied. The ChatGPT plugin pages do not expose endpoints.

### Relevance snapshot

The MCPTop popularity snapshot is dated December 10, 2026 and has 17,021 unique rows on nine pages. Scores use `Math.round(100 * (17021 - rank) / 17021)`; servers listed only in ChatGPT get 50. Serialized as `<id>\t<rank>\n` lines sorted by rank and then id, the snapshot has SHA-256 `a04ff44e7be4a4607ed54cfaf2780b6630015c0e39c672167c6b09845e032c5a`. All 29 Claude-listed additions reproduce their supplied score.

For each Claude-listed record, listing IDs were resolved to UUIDs (`connector.` stripped, `wf.*` mapped through the `directoryUrl` of the marketplace item, plugins skipped because the ranking lists connectors only). A score was changed only when the listing's marketplace `serverUrl`, or failing that its MCPTop Connector URL, exactly equals a primary, browser or alternative catalog URL. The one exception is `feedhive`, whose Connector URL differs from the catalog origin only by the final slash of an empty path. The best-ranked confirmed listing sets the score, and tied listings are recorded. Differences under 3 points were left alone.

The [evidence table](catalog-batch-37-relevance-evidence.tsv) has one row per revision: 85 `applied`, 4 `applied-section-c` (`vapi`, `feedhive`, `valuedge`, `higgsfield`) and 23 `deferred` rows. A deferred row keeps the old score, and its note gives the listing URL that does not match the catalog (a client-specific path or query, a tenant placeholder, or no published URL). `lseg-ai` is held because its Claude listing has left the ranking. The 469 unmatched Claude connectors, the 127 URL-matched records without Claude listings and the 35 unlisted, unscored records are left for a later batch.

## Batch 38 import

The catalog grew from 1,442 to 1,472 records against `d2639c73`. All 30 additions are internal additions; none matched an existing record by Claude directory ID or normalized URL. Each new record carries a Claude listing `{ directory: "claude", id: "connector.<UUID>", url: "https://claude.ai/directory/<UUID>" }` and a generated monogram logo. Scores use `Math.round(100 * (17427 - rank) / 17427)` against the December 11, 2026 MCPTop snapshot (17,427 rows). [Tracking issue #838](https://github.com/integry/mcptest/issues/838)

### Substitutions

Strava, Udemy Business and Audible answered the validator with an HTML HTTP 403 that it classifies as bot protection (`unknown`, `bot_protection`), and ZipRecruiter answered HTTP 429 (`rate_limited`) in two of three runs. They were skipped and replaced by the reserves Modjo, Canny, Maze and Dreamdata, in that order. The reserves' Claude UUIDs and endpoints come from the MCPTop Claude directory data, and each endpoint is stated on the publisher page used as its source. Adobe for Creativity and Expedia also returned HTTP 403, but without a bot-protection page, so the validator counts them as authentication challenges and reports them online; their caveats say the handshake and tool list are unverified.

### Endpoint validation

`npm run validate-catalog -- --only <id>` reported all 30 primaries online on December 12, 2026:

| Records | Observation |
| --- | --- |
| `galaxus`, `tradingcalc`, `taxdoctor-korea-tax-law` | Anonymous handshake and tool list; no authentication advertised. Galaxus has no stored capability snapshot because one of its discovery calls did not complete. |
| `jobdatalake`, `animatedwebs`, `supraise-shopping`, `context-dev`, `telnyx-ai-connector`, `agensi`, `designmd`, `liftosaur`, `equibles` | Anonymous handshake and tool list, with OAuth authorization servers advertised. They are stored as `none` with `oauth` (and `api-key` where documented) as an alternative. |
| `adobe-for-creativity`, `expedia` | HTTP 403 without a bot-protection page, counted as an authentication challenge. |
| The other 17 OAuth servers | HTTP 401 with OAuth protected-resource metadata. The signed-in handshakes and tool lists are unverified. |

Galaxus, Telnyx AI Connector, Agensi, Expedia and Sensor Tower use a `client-directory` source, as the issue specifies: no publisher page stating their endpoint was supplied or found (Galaxus's announcement page blocked fetches, Telnyx documents a different server and Agensi documents only `/mcp/auth`). The ZipRecruiter documentation page no longer states its endpoint either, but ZipRecruiter was skipped. The Assembled article was read through the Zendesk Help Center API because the article page returned HTTP 403.

### Directory listings

ChatGPT listings were added for DesignMD, Equibles, Swoogo, Slite, TradingCalc (same URL with a `?set=…` query, noted in caveats), VideoDB (`/openai-mcp`, recorded as an alternative) and JobDataLake (`/chatgpt`, HTTP 401, recorded as an alternative). The listings for SE Ranking, Hostinger Mail, Zernio, Assembled, Clozd, Context.dev and Liftosaur were not attached: their publisher pages link or mention the ChatGPT app but do not state the server URL it uses. The ChatGPT apps named Adobe, Fred and Udemy are different servers and were not attached.

### Relevance updates

35 existing records were rescored as listed in the tracking issue. Every record held the expected starting value, so none were left unchanged. Dropbox, Datadog, Perplexity Computer, Descript, TikTok for Business, Lusha, Motion, Retool and Loomi Connect keep their scores because their listings point at client-specific, placeholder or missing URLs.

## Batch 39 import

The catalog grew from 1,477 to 1,507 records against `6857509b`. All 30 additions are internal additions; none matched an existing record by Claude directory ID or normalized URL. Each new record carries a Claude listing `{ directory: "claude", id: "connector.<UUID>", url: "https://claude.ai/directory/<UUID>" }`. Scores use `Math.round(100 * (19646 - rank) / 19646)` against the Claude ranking snapshot of December 14, 2026 (19,646 rows). Official site icons were used for 25 records; `backstage`, `gondola-ai`, `musicatlas`, `entscheidsuche` and `ryze-ai` have generated monograms because no clean square mark was available (MusicAtlas's SVG embeds a data URL and entscheidsuche's icon is a generic magnifier). [Tracking issue #857](https://github.com/integry/mcptest/issues/857)

### Held servers and substitutions

The four servers held from batch 38 were validated again on December 15, 2026. Strava, Udemy Business and Audible still answered with an HTML HTTP 403 that the validator classifies as bot protection, and ZipRecruiter answered HTTP 429 (`rate_limited`) in three of four runs, so none of them replaced a section B record. All 30 servers listed in the issue validated online, so no reserves were used.

### Endpoint validation

`npm run validate-catalog -- --only <id>` reported all 30 primaries online on December 15, 2026:

| Records | Observation |
| --- | --- |
| `homh`, `optimnow-cloud-finops`, `pci-concursos`, `sketchy-medical`, `musicatlas`, `entscheidsuche` | Anonymous handshake and tool list; no authentication advertised. |
| `backstage`, `podscribe`, `gondola-ai`, `easygerber`, `newsflash` | Anonymous handshake and tool list, with OAuth authorization servers advertised. They are stored as `none` with `oauth` (and `api-key` where documented) as an alternative. Gondola has no stored capability snapshot because `resources/list` and `prompts/list` answer "authentication required"; its `tools/list` returned 47 tools. |
| `r3` | HTTP 401 with OAuth protected-resource metadata, although the directory import recorded an anonymous handshake. It is stored as `oauth` and the difference is noted in its caveats. |
| The other 18 OAuth servers | HTTP 401 with OAuth protected-resource metadata. The signed-in handshakes and tool lists are unverified. |

`homh`, `r3` and `autods` use a `client-directory` source: no publisher page stating their endpoint was supplied or found. The alternative endpoints for Gondola (`/mcp/auth`), EasyGerber (`/api/mcp/account`), Epidemic Sound (the directory-specific `/a/mcp-service/listed/mcp` path), JumpCloud (EU and India) and Vitally (read-only) each returned HTTP 401 with OAuth metadata.

### Directory listings

ChatGPT listings were added for Atlan and Luma. Each publisher page links the same ChatGPT app ID and states a single server URL equal to the catalog URL. The pending ChatGPT apps for Homh, Backstage, Gondola, Sketchy, MusicAtlas, EasyGerber, Perk, Jamie, Avoma, UXKIN and Octus were not attached. Their pages either mention the ChatGPT app without stating which server URL it uses or have no publisher page. EasyGerber documents two endpoints with separate authorizations.

### Relevance updates

`lacuna-research` 94 → 97 (rank 642), `icons8` 91 → 94 (rank 1,196), `paddle` 91 → 94 (rank 1,258), `vapi` 91 → 94 (rank 1,266), `weinc-instant-website` 90 → 93 (rank 1,462) and `coworkingview` 87 → 90 (rank 2,062). No other existing score changed.

### First-paint harness change

This batch also changes `scripts/first-paint.js` so its local test server gzips text assets (`.html`, `.js`, `.css`, `.json`, `.svg`, `.xml`, `.txt`) when the browser sends `Accept-Encoding: gzip`, as the deployed host does. The app bundle (`bootstrapApp-*.js`) carries the whole catalog: about 9.7 MB raw and about 2.0 MB gzipped. The harness used to send it uncompressed through the throttled link (about 20 Mbit/s), so it timed a download several times larger than a visitor's.

Before the change, filtered catalog links (`?auth=oauth`, `?category=...`) took about 6.5 s to mount locally against the 7 s capture window. After it they take about 1.9–2.0 s (local measurements from commit `829d52d`). On commit `9c049d3`, which added this batch's 30 records without the change, CI failed in the filtered-catalog tests of `scripts/first-paint.test.js`: the final sample's phase was `static` instead of `react`. Each later catalog batch grows the bundle and would hit the same limit.

No first-paint budgets, thresholds, capture windows or assertions changed. Only the transport encoding changed, to match production.

## Batch 40 import

[Issue #862](https://github.com/integry/mcptest/issues/862) adds 30 servers to the 1,513 on master at `731edf7c`. Checking directory IDs first (including Claude UUIDs without the `connector.` prefix), then normalized primary, browser and alternative URLs found no duplicates. No reserves were needed. All 30 use locally generated monograms.

### Discovery on December 16, 2026

All 30 exact URLs completed Streamable HTTP initialization and tool discovery without credentials. A separate `tools/list` check confirmed every observed count and retained tool name. Eleven primaries advertised OAuth. No tools were invoked, and authenticated operations remain unverified.

The validator completed pagination for all 30 tool lists. The following lists exceeded the catalog’s storage limits. The sanitized snapshots record the omitted counts and mark the tool sections partial.

| Server | Observed | Retained | Omitted |
| --- | ---: | ---: | ---: |
| Pipeworx | 8,255 | 43 | 8,212 |
| Orla | 150 | 23 | 127 |
| Himalayas | 78 | 57 | 21 |
| Synergieloc CAO | 18 | 10 | 8 |

Pipeworx returned 8,255 distinct names at the [documented gateway](https://pipeworx.io/faq/), including all 19 names on the Claude route. The SHA-256 of the sorted UTF-8 names, each followed by LF, was `e7f66cf15121807dfd8f2cbe84e54c631736d48b507c63bac244d4ac184a437e`. The compact JSON inventory occupies 38,908 bytes including 12 prompts. The raw gateway response is excluded.

### Sources and rankings

The nine Claude sources cover Monotype Fonts, TravExp, PubCrawl, Synergieloc CAO, PurpleLink LaTeX, OpenMortgage, JuriBase, Convex and Interior Company. No publisher guide was found that names the exact primary for these entries. The [MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/tech.thecompound.openmortgage%2Fopenmortgage/versions/0.1.1) also confirms the OpenMortgage URL. The other 21 use the supplied publisher sources. Cyber Library’s guide returned HTTP 429 during review. Its public ChatGPT release confirms the endpoint.

All 14 added ChatGPT listings match URLs in their public release records at `https://chatgpt.com/backend-anon/ps/plugins/<listing-id>`. Both ResumeNext pairs list identical tool names within each pair. The 72 Himalayas ChatGPT tools are a subset of the primary’s 78. SEO Automation and AI SEO Crew share an identity and 13 tools. The 3DJ CAD route lists 25 of the primary’s 32 tools under the same identity.

Scores use the December 16 Claude ranks in the issue and `Math.round(100 * (21613 - rank) / 21613)`. Existing changes are LaunchDarkly (323 → 99), Perplexity API (351 → 98), Blockscout (655 → 97), Keywords Everywhere (1,994 → 91) and 3DJ Studio (1,657 → 92). EasyGerber stays at 91 because the new ChatGPT match supplies no fresh Claude rank.

## Batch 41 import

[Issue #875](https://github.com/integry/mcptest/issues/875) adds 30 servers to the 1,547 records on master at `b64e40af`, for 1,577 in total. All 30 are internal additions. Checking Claude directory IDs first, then normalized primary and alternative URLs, found no duplicates. Each record has a Claude listing `{ directory: "claude", id: "connector.<UUID>", url: "https://claude.ai/directory/<UUID>" }` and a locally generated monogram. The UUIDs for RIA Sign, Dealpuffin, Overstappen.nl and Brightcove were not in the issue. They were read from the [Claude connector index](https://claude.com/marketplace/connectors-plugins) on December 17, 2026 by matching the endpoint URL. Overstappen.nl was matched on its Claude route, `/claude/mcp`.

### Substitution

On December 17, 2026, Melio (`https://mcp.melio.com/mcp`) returned an HTML HTTP 403. The validator classified it as bot protection (`unknown`, `bot_protection`). Melio was dropped and replaced by reserve 1, Brightcove (rank 1,064 → 95, Claude directory source). No other reserve was needed.

### Endpoint validation

`npm run validate-catalog -- --only <id>` reported all 30 primaries online on December 17, 2026:

| Records | Observation |
| --- | --- |
| `overstappen` | Completed an anonymous handshake and tool listing, with no authentication advertised. The neutral `/mcp` route lists 3 tools. The Claude route `/claude/mcp`, recorded as an alternative, lists only `compare-energy`. |
| `ria-sign` | Completed an anonymous handshake and listed 20 tools, with OAuth authorization servers advertised. Stored as `none`, with `oauth` as an alternative. |
| `dealpuffin` | An MCP `2025-06-18` initialize without credentials succeeded and listed 15 tools. The validator's probe received HTTP 401 with OAuth protected-resource metadata. Following the `r3` precedent from batch 39, the record is stored as `oauth` and a caveat explains the difference. |
| `zomato`, `thumbtack` | HTTP 401 with a Bearer challenge that names no `resource_metadata` URL. The validator found OAuth metadata at the well-known path. |
| `verisk-underwriting-intelligence` | HTTP 401 with `Bearer realm="sso.verisk.com"` and no OAuth protected-resource metadata. |
| The other 25 OAuth servers | HTTP 401 with OAuth protected-resource metadata. Signed-in handshakes and tool lists are unverified. |

Every alternative endpoint returned HTTP 401 with OAuth protected-resource metadata:

- Runway Dev `/mcp/claude`, which uses a separate issuer.
- Helena `/api/mcp/directory` and `/api/mcp/chatgpt`.
- Opus Growth `/mcp/claude`.
- Didit `/mcp/claude`.
- The eight Sumo Logic regional hosts (kr, us2, au, ca, fed, eu, de, jp).
- The six Vani data-center hosts (eu, in, com.au, ca, sa, ae).

### Sources and listings

Fourteen records use a publisher source: Zomato, Runway Dev, Beautiful.ai, Justworks, Sumo Logic, Bitsight, Opus Growth, Belvo, Didit, Subframe, Rhizome AI, Vani, Zoom Whiteboard and Windmill HR. The Beautiful.ai and Justworks articles were read through the Zendesk Help Center API because their pages returned a challenge page. The other 16 use a `client-directory` source.

ChatGPT listings were added for Runway Dev, Beautiful.ai, Helena, Copilot Money, Opus Growth, Jetpost, SuperMe, Subframe, Rhizome AI and Zoom Whiteboard. Each URL was checked against the public release record at `https://chatgpt.com/backend-anon/ps/plugins/<listing-id>`. Helena's release declares `/api/mcp/chatgpt`, which is recorded as an alternative. The Melio listing was not added because Melio was dropped.

Scores use the Claude ranking snapshot of December 17, 2026 (22,392 rows) and `Math.round(100 * (22392 - rank) / 22392)`. No existing score changed. The Zoho CRM and Zoho Books shared routes are left for a separate follow-up.

## Logo backfill batch 2

GitHub issue [#878](https://github.com/integry/mcptest/issues/878) tracks this backfill. Batch 1 ([#834](https://github.com/integry/mcptest/pull/834)) replaced the `mercury`, `valyu`, `logrocket` and `qrcodekit` monograms. This batch replaces 27 more `generated-fallback` monograms with official marks retrieved on December 18, 2026. Only logo files, the logo fields of these records and a few descriptions changed; endpoints and auth fields are unchanged.

Every SVG has a `viewBox` and contains no scripts, event handlers, external references or embedded rasters. PNG transparency was checked pixel by pixel, not only by color type: each accepted PNG has fully transparent corners.

| Catalog entry | File | `logoSourceKind` | Source | Changes to the asset |
|---|---|---|---|---|
| `dashthis` | SVG | `official-site` | `https://dashthis.com/safari-pinned-tab.svg` | XML prolog, DOCTYPE and potrace metadata removed; fill set to `#17ccb0`, the `mask-icon` color on dashthis.com |
| `keywordseverywhere` | SVG | `official-site` | `https://keywordseverywhere.com/safari-pinned-tab.svg` | XML prolog, DOCTYPE and potrace metadata removed |
| `bob-tools` | PNG 192 px | `official-site` | `https://bob.tools/icon.png` | None |
| `sololemonx` | PNG 512 px | `official-site` | `https://sololemonx.com/favicon/android-chrome-512x512.png` | None |
| `sololemonx-wall` | PNG 512 px | `official-site` | `https://wall.sololemonx.com/favicon/android-chrome-512x512.png` | None |
| 16 `govbot-*` records | SVG | `official-site` | `https://<subdomain>.govbot.ai/favicon.svg`; `https://govbot.ai/assets/favicon.svg` for `disasters`, `water`, `counties` and `legislation`, whose `/favicon.svg` returns 404 | None. All 13 files served were byte-identical (the same star mark) |
| `grep` | SVG | `simple-icons` | `https://github.com/simple-icons/simple-icons/blob/16.38.0/icons/vercel.svg` | None. Grep is a Vercel product ([Vercel acquires Grep](https://vercel.com/blog/vercel-acquires-grep)), and the catalog lists it as "Grep by Vercel" |
| `pandavideo` | PNG 512 px | `official-site` | `https://framerusercontent.com/images/QSlQutGeKdyiHN1gTBi5ShezLg.png` (the icon `pandavideo.com` declares) | Downscaled from 1080 px to 512 px |
| `higgsfield` | PNG 512 px | `official-site` | `https://higgsfield.ai/pwa/icon-512.png` | None |
| `windsor-ai` | PNG 310 px | `official-site` | `https://windsor.ai/wp-content/uploads/2020/02/favicon-310.png` | None |
| `hyperframes` | SVG | `official-site` | `https://hyperframes.heygen.com/favicon.svg` | None |
| `tally` | SVG | `official-site` | `https://tally.so/favicon.svg` | None |

The `sololemonx` `apple-touch-icon.png` files suggested in the issue are opaque. The 512 px web-app icons in the sites' manifests are used instead.

### Descriptions

Descriptions were checked against the publisher pages. Each govbot description now ends with "No account or sign-in is required.", as each govbot site states. These descriptions now name the auth method:

- `dashthis`: OAuth sign-in with a DashThis login ([dashthis.com/mcp](https://dashthis.com/mcp/)).
- `keywordseverywhere`: read-only tools behind OAuth sign-in with an e-mail one-time code ([setup guide](https://mcp.keywordseverywhere.com/docs/claude)).
- `pandavideo`: OAuth, or a Panda Video API key in the `Authorization` header ([MCP reference](https://docs.pandavideo.com/reference/mcp)). The reference shows the header value as `panda-<key>`, while the record's optional `requiredHeaders` template is `Bearer <PANDAVIDEO_API_KEY>`. Auth fields are out of scope here, so the template is left for a follow-up.
- `bob-tools`: the tool list is anonymous, and the publisher documents OAuth 2.0 sign-in for account data ([bob.tools/mcp](https://bob.tools/mcp/)).

### Skipped candidates

| Candidate | Reason |
|---|---|
| `versium` | `versium.com` returned HTTP 429. The only icon on `reach-help.versium.com` besides `favicon.ico` is a 180 px `apple-touch-icon.png` with no alpha channel. |
| `vestd` | The only site icon is a 100 px PNG with no alpha channel, and `/favicon.svg` returns 404. |
| `wispr-flow` | The 256 px touch icon is opaque, and the transparent favicon is 48 px, under the 128 px minimum. No SVG. |
| `mobbin` | `favicon.svg` embeds a base64 JPEG, and `apple-touch-icon.png` is opaque. |
| `metricool` | The 512 px web-app icon fills the canvas: only its anti-aliased edge pixels are not fully opaque. No SVG. |
| `typeform` | `favicon.ico` and an opaque 256 px touch icon. |
| `ticktick` | `favicon.ico` and opaque touch icons. No SVG or manifest. |
| `zoho-crm`, `zoho-desk`, `zoho-books` | The product pages serve only `favicon.ico`. The only SVG is a 139×44 product wordmark, unreadable in the 40 px square logo slot. |
| `tableau-cloud` | `tableau.com` returned HTTP 403. Simple Icons has no `tableau.svg` at 16.38.0 or 15.0.0, and Tableau is a Salesforce brand. |
| `healthvietnam` | Not on master (still in open PR #864). |
| Earlier rejects (`axiom`, `greptile`, `beehiiv`, `motherduck`, `alpha-vantage`, `descope`, `feedhive`, `octolens`, `octoparse`, `zeroheight`, `telerivet`, `jitsu`, `unstoppabledomains`, `elfsight`, `gitmcp`, `unlayer`, `salesforce`) | Not retried. No new official asset was found. |

## Logo backfill batch 3

GitHub issue [#887](https://github.com/integry/mcptest/issues/887) tracks this backfill, using the conventions of batch 2 ([#879](https://github.com/integry/mcptest/pull/879)). Candidates were taken in order of the oldest `logoRetrievedAt` date: the 2026-10-20 group, then the 2026-10-25 group, then later entries where an earlier one could not be sourced. This batch replaces 20 `generated-fallback` monograms with official marks retrieved on December 19, 2026. Only logo files, the logo fields of these records and six descriptions changed; endpoints and auth fields are unchanged.

Every SVG has a `viewBox` and contains no scripts, event handlers, external references or embedded rasters. PNG transparency was checked pixel by pixel: each accepted PNG has fully transparent corners. Each asset was also rendered and checked by eye. Because Chromium ignores a dangling mask reference, the PopHIVE file passed a check by eye in Chromium while its `<g>` still pointed at a missing mask id. It now points at its own `SvgjsMask1001` mask and renders the same in Firefox and Chromium, and `validate-catalog-assets` now rejects any internal `url(#…)` or `href="#…"` reference to a missing id.

| Catalog entry | File | `logoSourceKind` | Source | Changes to the asset |
|---|---|---|---|---|
| `gitmcp` | PNG 512 px | `official-site` | `https://gitmcp.io/img/icon_black_cropped.png` | Padded from 694×690 px to a square with transparent pixels, then downscaled to 512 px |
| `greptile` | SVG | `official-site` | `https://www.greptile.com/logo.svg` | None |
| `descope` | SVG | `official-site` | `https://www.descope.com/logo.svg` | XML prolog and Illustrator comment removed |
| `alpha-vantage` | PNG 256 px | `publisher-repository` | `https://avatars.githubusercontent.com/u/50210747?s=256&v=4` (avatar of the `alphavantage` organization that publishes `alpha_vantage_mcp`, linked from `mcp.alphavantage.co`) | None |
| `salesforce` | SVG | `official-brand` | `https://cdn.prod.website-files.com/691f4b0505409df23e191b87/69416b267de7ae6888996981_logo.svg` (the logo on `brand.salesforce.com`) | None |
| `beehiiv` | PNG 512 px | `official-site` | `https://beehiiv-marketing-images.s3.amazonaws.com/Redesign2023/favicon.png` (the icon `beehiiv.com` declares) | Downscaled from 999 px to 512 px |
| `elfsight` | SVG | `official-site` | `https://elfchatbot.com/icon.svg` (the Elfsight AI Chatbot product site) | Editor comment removed |
| `jitsu` | SVG | `publisher-repository` | `https://github.com/jitsucom/jitsu/blob/be7d8e21a38ebfdb6cd442536606d1baf549d2aa/webapps/console/public/logo.svg` | None |
| `octolens` | SVG | `official-site` | `https://octolens.com/assets/landing/logo.svg` | None |
| `octoparse` | PNG 256 px | `official-site` | `https://www.octoparse.com/favicon.ico?v1` | The 256 px PNG inside the ICO, extracted unchanged |
| `unstoppabledomains` | SVG | `official-site` | `https://storage.googleapis.com/unstoppable-client-assets/images/favicon/icon.svg` (the icon `unstoppabledomains.com` declares) | `prefers-color-scheme: dark` rule removed; it turns one path near-white, which disappears on the white logo tile |
| `versium` | PNG 512 px | `official-site` | `https://versium.com/wp-content/uploads/2025/08/cropped-cropped-cropped-cropped-Versium_Logo_256.png` | None |
| `wachete` | SVG | `official-site` | `https://www.wachete.com/img/favicon/favicon.svg` | Favicon generator's outer `<svg>` wrapper and its no-op filter `<style>` removed |
| `feedhive` | PNG 256 px | `official-site` | `https://www.feedhive.com/favicon.ico?favicon.71ae01f0.ico` | The 256 px PNG inside the ICO, extracted unchanged |
| `zip-codes` | SVG | `official-site` | `https://www.zip-codes.com/favicon.svg` | None |
| `repostit` | PNG 512 px | `official-site` | `https://repostit.io/icon.png` | None |
| `mcp-pdf-viewer`, `mcp-sheet-music` | SVG | `simple-icons` | `https://github.com/simple-icons/simple-icons/blob/16.38.0/icons/modelcontextprotocol.svg` | None. Both are example servers published by the Model Context Protocol project |
| `granted` | PNG 256 px | `official-site` | `https://grantedai.com/favicon.ico?favicon.2695e57e.ico` | The 256 px PNG inside the ICO, extracted unchanged |
| `pophive` | SVG | `official-site` | `https://www.pophive.org/img/meta/favicon.svg` | Favicon generator's outer `<svg>` wrapper and its no-op filter `<style>` removed |

### Descriptions

Descriptions were checked against the publisher pages. These now name the auth method or were corrected:

- `jitsu`: the tools mirror the Management API (configuration, connector syncs, live events, testing and usage statistics); OAuth 2.1, or an API key as `Authorization: Bearer <api-key>` ([jitsu.com/docs/mcp](https://jitsu.com/docs/mcp)).
- `octolens`: OAuth sign-in, no API key ([octolens.com/mcp](https://octolens.com/mcp)).
- `feedhive`: OAuth, or an API key as `Authorization: Bearer` ([docs.feedhive.com/mcp](https://docs.feedhive.com/mcp)).
- `zip-codes`: works without a key in demo mode with some fields withheld; a key in the `x-api-key` header gives complete answers ([zip-codes.com/api/mcp](https://www.zip-codes.com/api/mcp)).
- `wachete`: assistants can create and read monitors ([wachete.com/faq](https://www.wachete.com/faq)); OAuth as already recorded.
- `versium`: OAuth with dynamic client registration ([MCP overview](https://reach-help.versium.com/docs/mcp-overview)).

### Skipped candidates

| Candidate | Reason |
|---|---|
| `axiom` | The site serves an 8-bit 48 px `favicon.ico` and a white-only wordmark SVG. The GitHub avatar is a placeholder. |
| `motherduck` | `favicon.ico` is 48 px, `apple-touch-icon.png` is opaque, and the media-kit image is a wide wordmark. |
| `telerivet` | `favicon.ico` is 16 px. The `Telerivet` GitHub organization is not verified or linked from the API docs. |
| `unlayer` | `favicon.svg` embeds a raster image. The GitHub avatar is a placeholder. |
| `vestd` | The site icon is a 100 px opaque PNG; the only SVG is a white-only wordmark. |
| `zeroheight` | `favicon.ico` is a single 75 px image, and the GitHub avatar is an opaque JPEG. |
| `zylalabs` | `zylalabs.com` returned HTTP 403. |
| `webeyez`, `xranks` | The sites returned HTTP 520 and 429. |
| `zabihah`, `borghq-odin` | Only 48 px `favicon.ico` files. |
| `leadboxer`, `neverapply`, `lianxiaozhi`, `menloinsurance`, `datacircle` | Only opaque icons or icons under 128 px. |
| `ecommercedataapi` | `favicon.svg` embeds a data URL. |
| `the-old-ways` | `favicon.svg` draws a rune with a `<text>` element, so it depends on the viewer's fonts. |
| `macalculatriceenligne` | The undeclared `/favicon.svg` and the declared touch icon and 512 px icons show different marks. The 512 px icons are opaque. |
| `alfie-everyday`, `excessionlabs` | No site icon, or only a 5×5 px pixel favicon. |

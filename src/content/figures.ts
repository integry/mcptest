/**
 * Article figures: WebP workflow graphics or hand-authored SVG diagrams in `src/content/figures/<article-slug>/<name>.svg`,
 * placed in an article with a standalone Markdown image line:
 *
 *   ![Alt text](../figures/<article-slug>/<name>.svg "Caption")
 *
 * The SVG is inlined into the page, so it is styled by the site's tokens
 * through the `fig-*` classes in ReadingLayout.css and follows the light and
 * dark themes. This module has no browser, React or Node dependencies; the
 * app, the tests and the build script share it. See docs/article-figures.md.
 */

export interface FigureReference {
  /** Article slug that owns the figure; also its directory name. */
  slug: string;
  /** File name without the extension. */
  name: string;
  /** Omitted for the existing inline SVG format. */
  raster?: true;
  alt: string;
  caption?: string;
}

/** Local WebP illustrations have consistent dimensions and no layout shift. */
export const RASTER_WIDTH = 1200;
export const RASTER_HEIGHT = 700;
export const RASTER_COMPACT_WIDTH = 640;
export const RASTER_COMPACT_HEIGHT = 360;
export const RASTER_MAX_BYTES = 160 * 1024;
export const RASTER_COMPACT_MEDIA = '(max-width: 767.98px)';
export const rasterFigurePath = (slug: string, name: string, compact = false) =>
  `/article-images/${slug}/${name}${compact ? '-compact' : ''}.webp`;

// Editorial annotation coordinates are percentages of each source image,
// not of the article or the caption. Mobile art has its own composition and a few tighter label positions.
type DiagramLabel = readonly [text: string, x: number, y: number, compactX: number, compactY: number, compactScale?: number, compactWidthCh?: number];
const DIAGRAM_LABELS: Record<string, readonly DiagramLabel[]> = {
  'convert-local-stdio-mcp-server-to-remote/state-boundary': [
    ['Local: stdio', 29, 15, 29, 15],
    ['Shared HTTP', 74, 13, 75, 12],
    ['Client A', 11, 54, 10, 53],
    ['Client B', 11, 83, 10, 82],
    ['One process each', 31, 91, 32, 93],
    ['State A', 64, 91, 64, 92],
    ['State B', 85, 91, 87, 92],
  ],
  'deploy-remote-mcp-server-on-aws-lambda/response-timing': [
    ['Invocation starts', 27, 82, 28, 86],
    ['Response ends', 86, 82, 82, 86],
  ],
  'deploy-remote-mcp-server-on-fly-io/fly-service-routing': [
    ['MCP client', 14, 67, 13, 68],
    ['HTTPS :443', 27, 42, 26, 39],
    ['Fly Proxy', 41, 69, 41, 81.5],
    ['/healthz probe', 57, 27, 57, 20],
    ['HTTP :8080', 55, 67, 50.5, 72],
    ['App Machines', 79, 81, 79, 82],
  ],
  'deploy-remote-mcp-server-on-google-cloud-run/tls-boundary': [
    ['MCP client', 14, 69, 13, 70],
    ['Public HTTPS', 34, 43, 33, 42],
    ['Cloud Run edge', 63, 28, 63, 26],
    ['TLS ends here', 61, 84, 61, 84.5],
    ['HTTP', 78, 43, 80, 41],
    ['Container', 86, 77, 86, 75],
  ],
  'deploy-remote-mcp-server-on-vercel/vercel-rewrite': [
    ['Vercel edge', 16, 65, 16, 67],
    ['Rewrite', 42, 60, 43, 62],
    ['MCP function', 65, 76, 68, 76],
    ['Shared handler', 84, 87, 82, 90],
  ],
  'how-to-vet-an-mcp-server/limited-pilot': [
    ['Endpoint + access', 20, 23, 21, 20],
    ['Limit scope', 26, 68, 21, 68.5],
    ['Synthetic-data pilot', 46, 75, 45, 78],
    ['Record results', 64, 24, 64, 19.5],
    ['Approve', 88, 30, 88, 29],
    ['Pause', 84, 82, 84, 83],
  ],
  'make-mcp-server-discoverable/discovery-start-points': [
    ['Known URL', 15, 15, 16, 12],
    ['Domain', 25, 41, 28, 39],
    ['Search', 13, 90, 13, 90],
    ['Server Card', 49, 19, 49, 19],
    ['AI Catalog', 61, 42, 60, 36],
    ['MCP Registry', 61, 80, 67.5, 83.5],
    ['MCP server', 85, 25, 84, 21],
    ['Registry results', 82, 91, 82, 93],
  ],
  'mcp-406-not-acceptable-415-and-405/request-status': [
    ['HTTP request', 15, 70, 16, 70],
    ['Method / URL', 68, 26, 73, 19],
    ['Bad Accept', 68, 42, 68.75, 36.25, 0.9],
    ['Content-Type', 68, 62, 70.25, 55.75, 0.9],
  ],
  'mcp-long-running-tools/task-or-job': [
    ['Native Tasks', 18, 16, 19, 12.5],
    ['Task ID', 35, 35.5, 37, 22],
    ['tasks/get', 59, 30, 59, 29],
    ['Tool result', 84, 23, 84, 22],
    ['Portable job', 17, 92, 17, 93],
    ['Job ID', 36, 81, 35, 81],
    ['Poll status', 59, 86, 60, 87],
    ['Read result', 85, 83, 86, 84],
  ],
  'mcp-oauth-2-1-reference/metadata-chain': [
    ['Read challenge', 27, 25, 26, 25],
    ['Discover issuer', 42, 91, 41, 91],
    ['OAuth endpoints', 77, 91, 77, 91],
  ],
  'mcp-server-authentication-patterns/choose-credential': [
    ['MCP client', 14, 72, 15, 72],
    ['Choose auth', 38, 81, 38, 83],
    ['API key', 68, 23, 66, 23],
    ['Static bearer', 69, 41, 69, 40],
    ['OAuth sign-in', 68, 81, 68, 83],
  ],
  'mcp-server-connected-but-no-tools/trace-tool-discovery': [
    ['MCP client', 13, 77, 13, 77],
    ['tools/list', 31, 57, 31, 59],
    ['No call', 62, 23, 63, 22],
    ['JSON-RPC error', 64, 42, 67, 38],
    ['Empty tools', 67, 59, 65, 72],
    ['Check client', 63, 12, 64, 11],
    ['Inspect error', 66, 51, 66, 52],
    ['Check access', 70, 83, 70, 86],
  ],
  'mcp-tool-errors-agents-can-act-on/failure-channel': [
    ['Bad request', 32, 19, 31, 16],
    ['JSON-RPC error', 70, 25, 70, 22],
    ['Valid request', 30, 54, 34, 67.5],
    ['Tool runs', 59, 47, 50, 46],
    ['Tool result', 84, 86, 83, 90.5],
    ['isError: true', 84, 78, 84, 81],
  ],
  'remote-mcp-server-401-unauthorized/challenge-or-rejection': [
    ['MCP client', 13, 73, 13, 73],
    ['First call: no token', 35, 13, 37, 11.5],
    ['401 challenge', 48, 19, 47, 21],
    ['OAuth discovery', 81, 23, 81, 20],
    ['Retry + token', 27, 86, 22, 90],
    ['Rejected', 47, 80, 46, 78],
    ['Check token', 67, 85, 65, 90],
    ['Check proxy', 86, 77, 85, 79],
  ],
  'remote-mcp-server-with-express/middleware-order': [
    ['Browser preflight', 18, 21, 20, 21],
    ['MCP POST', 16, 69, 16, 70],
  ],
  'should-you-build-mcp-server/distribution-choice': [
    ['Who needs it?', 16, 70, 17, 72],
    ['HTTP API', 56, 17, 55, 18.5],
    ['Apps / services', 81, 9, 80, 9],
    ['1 host: call / plugin', 56.5, 39, 52, 36, 0.9],
    ['MCP server', 49, 82, 49, 83],
    ['Many MCP hosts', 79, 93, 79, 93],
  ],
  'test-mcp-server-with-curl-and-postman/choose-curl-sequence': [
    ['Stateless HTTP', 21, 17, 21, 15],
    ['Version', 54, 17, 55, 16],
    ['Method', 60, 37, 62, 27],
    ['Parameters', 72, 50, 59, 37],
    ['Stateful 2025', 18, 92, 16, 94.5],
    ['Initialize', 34, 79, 31, 85],
    ['Session ID', 71, 59, 78, 49, 0.9],
    ['Initialized', 56, 87, 56, 89],
    ['tools/list', 77, 87, 78, 89],
  ],
  'which-mcp-tool-changes-break-clients/compatibility-choices': [
    ['Tool change', 15, 72, 15, 74],
    ['Optional input', 59, 16, 54, 15],
    ['Rename tool', 47, 40, 73.5, 40, 0.9, 7],
    ['Schema change', 41.5, 70.5, 56, 82],
    ['Compatible', 84, 12, 83, 11],
    ['Breaking', 80, 59, 77, 59],
    ['Manual review', 82, 91, 81, 92],
  ],
  'mcp-tool-output-schemas-and-structured-content/two-result-channels': [
    ['Tool result', 15.5, 65.91, 15.5, 65.91],
    ['outputSchema', 53.25, 11.36, 53.25, 10.36],
    ['structuredContent', 56.5, 35.45, 61, 49.95],
    ['content', 53, 67.73, 53, 67.73],
    ['Application code', 76.5, 44.09, 76.5, 40.59],
    ['Model', 76.5, 91.36, 76.5, 91.36],
  ],
  'designing-production-mcp-server/shared-workflow-state': [
    ['Call 1', 28.25, 41.82, 28.25, 41.82],
    ['Call 2: job ID', 26, 63.18, 25, 63.18],
    ['Worker A', 57.25, 12.27, 57.25, 12.27],
    ['Worker B', 57.25, 89.09, 57.25, 89.09],
    ['MCP client', 15, 80.91, 15, 80.91],
    ['Shared store', 85, 67, 85, 79.5],
  ],
  'mcp-long-running-tools/deadline-versus-idle': [
    ['Fixed deadline', 28.5, 17.27, 28.5, 17.27],
    ['Call starts', 16.75, 40, 16.75, 40],
    ['Hard stop', 71, 17.73, 71, 17.73],
    ['Idle timer', 24.75, 62.27, 24.75, 62.27],
    ['Progress', 40.75, 87.73, 40.75, 87.73],
    ['Idle window', 59.75, 62.27, 57.25, 62.27],
    ['Time', 87.5, 89.09, 87.5, 89.09],
  ],
  'mcp-tool-annotations-and-client-retries/lost-reply-retry': [
    ['Read tool', 17, 15.91, 17, 15.91],
    ['Write tool', 17.25, 57.27, 17.25, 57.77],
    ['Reply lost', 38.25, 48.18, 38.25, 48.18],
    ['Retry', 57.5, 25.91, 57.5, 25.91],
    ['Repeat', 57.75, 67.73, 57.75, 67.73],
    ['No write', 82.75, 46.36, 82.75, 46.36],
    ['Duplicate risk', 82.25, 90.45, 82.25, 90.45],
    ['Commit', 26.25, 84.09, 27.25, 84.09],
  ],
};
export const rasterDiagramLabels = (slug: string, name: string) =>
  DIAGRAM_LABELS[`${slug}/${name}`] ?? [];
export const rasterDiagramLabelStyle = ([, x, y, compactX, compactY, compactScale, compactWidthCh]: DiagramLabel) => ({
  '--label-x': `${x}%`, '--label-y': `${y}%`,
  '--label-compact-x': `${compactX}%`, '--label-compact-y': `${compactY}%`,
  ...(compactScale ? { '--label-compact-scale': String(compactScale) } : {}),
  ...(compactWidthCh ? { '--label-compact-width': `${compactWidthCh}ch`, '--label-compact-space': 'normal' } : {}),
});

export interface FigureSvg {
  /** Value of the root `viewBox`, always `0 0 <width> <height>`. */
  viewBox: string;
  width: number;
  height: number;
  /** Markup between the root `<svg>` tags. */
  inner: string;
}

/** Classes a figure may use. ReadingLayout.css defines every one of them. */
export const FIGURE_CLASSES = [
  'fig-box',
  'fig-box-accent',
  'fig-line',
  'fig-line-accent',
  'fig-line-danger',
  'fig-dashed',
  'fig-guide',
  'fig-rule',
  'fig-head',
  'fig-head-accent',
  'fig-head-danger',
  'fig-dot',
  'fig-dot-accent',
  'fig-label',
  'fig-title',
  'fig-mono',
  'fig-muted',
  'fig-accent-text',
  'fig-danger-text',
] as const;

/** Widest figure the reading column shows without scaling it down. */
export const FIGURE_MAX_WIDTH = 720;

const SRC_PATTERN = /^\.\.\/figures\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)\.(svg|webp)$/;
const LINE_PATTERN = /^!\[([^\]]+)\]\((\S+?)(?:\s+"([^"]+)")?\)$/;
const FENCE_PATTERN = /^(`{3,}|~{3,})/;

/** The figure a Markdown image `src` points to, or null for any other URL. */
export const parseFigureSrc = (src: string): Pick<FigureReference, 'slug' | 'name' | 'raster'> | null => {
  const match = SRC_PATTERN.exec(src);
  return match ? { slug: match[1], name: match[2], ...(match[3] === 'webp' ? { raster: true } : {}) } : null;
};

/** The figure a whole Markdown line places, or null when the line is not a figure. */
export const parseFigureLine = (line: string): FigureReference | null => {
  const match = LINE_PATTERN.exec(line);
  const target = match && parseFigureSrc(match[2]);
  if (!match || !target) return null;
  return { ...target, alt: match[1].trim(), ...(match[3] ? { caption: match[3].trim() } : {}) };
};

interface BodyLine {
  text: string;
  index: number;
  inFence: boolean;
}

const bodyLines = (markdown: string): BodyLine[] => {
  let fence: string | null = null;
  return markdown.replace(/\r\n/g, '\n').split('\n').map((text, index) => {
    const marker = FENCE_PATTERN.exec(text)?.[1];
    if (fence) {
      const closes = marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length
        && text.trim() === marker;
      if (closes) fence = null;
      return { text, index, inFence: true };
    }
    if (marker) {
      fence = marker;
      return { text, index, inFence: true };
    }
    return { text, index, inFence: false };
  });
};

/** Every figure the Markdown places, in order. Lines inside code fences are ignored. */
export const findFigures = (markdown: string): FigureReference[] => bodyLines(markdown)
  .filter(line => !line.inFence)
  .map(line => parseFigureLine(line.text))
  .filter((figure): figure is FigureReference => figure !== null);

/**
 * Problems with how an article's Markdown uses images. Articles carry no
 * other images, so every `![...](...)` must be a figure line of its own,
 * owned by this article, with blank lines around it.
 */
export const validateFigureUsage = (markdown: string, slug: string): string[] => {
  const errors: string[] = [];
  const lines = bodyLines(markdown);
  const seen = new Set<string>();
  lines.forEach((line, position) => {
    if (line.inFence || !/!\[[^\]]*\]\(/.test(line.text.replace(/`[^`]*`/g, ''))) return;
    const where = `line ${line.index + 1}`;
    const figure = parseFigureLine(line.text);
    if (!figure) {
      errors.push(`${where}: an image must be a figure on its own line, ![alt](../figures/${slug}/<name>.svg "Caption") or the same path with .webp`);
      return;
    }
    if (figure.slug !== slug) errors.push(`${where}: figure belongs to ${figure.slug}, not ${slug}`);
    if (figure.alt.length < 20) errors.push(`${where}: figure alt text must say what the figure shows`);
    if (!figure.caption) errors.push(`${where}: figure needs a caption`);
    if (seen.has(figure.name)) errors.push(`${where}: figure ${figure.name} is placed twice`);
    seen.add(figure.name);
    const before = lines[position - 1];
    const after = lines[position + 1];
    if ((before && before.text.trim()) || (after && after.text.trim())) {
      errors.push(`${where}: a figure needs a blank line before and after it`);
    }
  });
  return errors;
};

const ROOT_PATTERN = /^<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/;
const FORBIDDEN_MARKUP: ReadonlyArray<[RegExp, string]> = [
  [/<(script|style|foreignObject|image|use|a|iframe|animate\w*|set)\b/i, 'only static shapes and text are allowed'],
  [/<!DOCTYPE|<!ENTITY|<\?/i, 'no doctype, entities or processing instructions'],
  [/\son[a-z]+\s*=/i, 'no event handler attributes'],
  [/\s(?:style|id|href|xlink:href|font-family|font-size|color|opacity|filter|mask|clip-path)\s*=/i,
    'style, id, href and font or colour attributes are not allowed; use the fig-* classes'],
  [/#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|url)\(/i, 'no colour values or url() references; colours come from the fig-* classes'],
];

// Both renderers inline this SVG, so accept only the static subset the
// diagrams actually draw. In particular, unknown tags and attributes must
// not slip through a blocklist or change meaning in the HTML SVG parser.
const ELEMENTS = new Map<string, string[]>([
  ['g', []],
  ['rect', ['x', 'y', 'width', 'height', 'rx', 'ry']],
  ['circle', ['cx', 'cy', 'r']],
  ['ellipse', ['cx', 'cy', 'rx', 'ry']],
  ['line', ['x1', 'y1', 'x2', 'y2']],
  ['polygon', ['points']],
  ['polyline', ['points']],
  ['path', ['d']],
  ['text', ['x', 'y', 'dx', 'dy', 'text-anchor']],
  ['tspan', ['x', 'y', 'dx', 'dy', 'text-anchor']],
]);
const NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
const SAFE_TEXT = /^(?:[^&<>]|&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)*$/u;

const checkStaticSvg = (attributes: string, inner: string): string[] => {
  const errors: string[] = [];
  const rootAttrs = attributes.trim();
  if (!/^(?:xmlns="http:\/\/www\.w3\.org\/2000\/svg"\s+viewBox="0 0 [1-9]\d* [1-9]\d*"|viewBox="0 0 [1-9]\d* [1-9]\d*"\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg")$/.test(rootAttrs)) {
    errors.push('the root takes only xmlns and a positive viewBox');
  }
  const parents: string[] = [];
  if (inner.includes('<!--')) return [...errors, 'SVG comments are not allowed'];
  for (const [part] of inner.matchAll(/<[^<>]+>|[^<]+|</g)) {
    const closes = /^<\/([a-z]+)>$/.exec(part);
    if (closes) {
      if (parents.pop() !== closes[1]) errors.push('unmatched SVG element');
      continue;
    }
    const opens = /^<([a-z]+)((?:\s+[a-z0-9-]+="[^"<>&]*")*)\s*(\/?)>$/.exec(part);
    if (opens) {
      const [, tag, extras, selfClosed] = opens;
      const geometry = ELEMENTS.get(tag);
      const parent = parents[parents.length - 1];
      if (!geometry || (parent === 'text' || parent === 'tspan' ? tag !== 'tspan' : tag === 'tspan')
        || (parent && !['g', 'text', 'tspan'].includes(parent))) {
        errors.push('only static shapes and text are allowed');
      }
      const seen = new Set<string>();
      for (const [, name, value] of extras.matchAll(/\s+([a-z0-9-]+)="([^"]*)"/g)) {
        const valid = name === 'class'
          || ((name === 'fill' || name === 'stroke') && value === 'none')
          || (geometry?.includes(name) && (
            name === 'text-anchor' ? ['start', 'middle', 'end'].includes(value)
              : name === 'd' ? /^[MmZzLlHhVvCcSsQqTtAa0-9+.,\s-]+$/.test(value)
                : name === 'points' ? /^[0-9+.,\s-]+$/.test(value)
                  : NUMBER.test(value)
          ));
        if (!valid || seen.has(name)) errors.push('unexpected SVG attribute or value');
        seen.add(name);
      }
      if (!selfClosed) parents.push(tag);
      continue;
    }
    if (!SAFE_TEXT.test(part) || (part.trim() && !['text', 'tspan'].includes(parents[parents.length - 1] ?? ''))) {
      errors.push('only static shapes and text are allowed');
    }
  }
  if (parents.length) errors.push('unmatched SVG element');
  return errors;
};

/** Problems with a figure's SVG source; empty when it follows the contract. */
export const validateFigureSvg = (source: string): string[] => {
  const svg = source.trim();
  const root = ROOT_PATTERN.exec(svg);
  if (!root) return ['the file must be a single <svg> element'];
  const errors: string[] = [];
  const [, attributes, inner] = root;
  errors.push(...checkStaticSvg(attributes, inner));
  if (!/\sxmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(attributes)) errors.push('the root needs xmlns="http://www.w3.org/2000/svg"');
  const viewBox = /\sviewBox="0 0 (\d+) (\d+)"/.exec(attributes);
  if (!viewBox) {
    errors.push('the root needs viewBox="0 0 <width> <height>" in whole numbers');
  } else if (Number(viewBox[1]) > FIGURE_MAX_WIDTH) {
    errors.push(`the viewBox may be at most ${FIGURE_MAX_WIDTH} wide`);
  }
  if (/\s(?:width|height|class)=/.test(attributes)) errors.push('the root takes only xmlns and viewBox');
  const body = attributes.replace(/\sxmlns="[^"]*"/, '') + inner;
  for (const [pattern, message] of FORBIDDEN_MARKUP) {
    if (pattern.test(body)) errors.push(message);
  }
  for (const [, name, value] of body.matchAll(/\s(fill|stroke)="([^"]*)"/g)) {
    if (value !== 'none') errors.push(`${name}="${value}" is not allowed; use a fig-* class (only "none" may be set inline)`);
  }
  const known = new Set<string>(FIGURE_CLASSES);
  for (const [, classes] of body.matchAll(/\sclass="([^"]*)"/g)) {
    for (const name of classes.split(/\s+/).filter(Boolean)) {
      if (!known.has(name)) errors.push(`unknown class ${name}`);
    }
  }
  if (!/<text\b/.test(inner)) errors.push('a figure needs text labels');
  for (const [, attrs] of inner.matchAll(/<(?:text|tspan)\b([^>]*)>/g)) {
    if (!/\sclass="[^"]+"/.test(` ${attrs}`)) errors.push('every <text> needs a fig-* class');
  }
  for (const [, attrs] of inner.matchAll(/<(?:rect|path|line|circle|ellipse|polygon|polyline)\b([^>]*)>/g)) {
    if (!/\sclass="[^"]+"/.test(` ${attrs}`)) errors.push('every shape needs a fig-* class');
  }
  return [...new Set(errors)];
};

/** Splits a valid figure into its viewBox and inner markup; throws on an invalid one. */
export const parseFigureSvg = (source: string): FigureSvg => {
  const errors = validateFigureSvg(source);
  if (errors.length) throw new Error(`Invalid figure SVG: ${errors.join('; ')}`);
  const [, attributes, inner] = ROOT_PATTERN.exec(source.trim())!;
  const [, width, height] = /\sviewBox="0 0 (\d+) (\d+)"/.exec(attributes)!;
  return { viewBox: `0 0 ${width} ${height}`, width: Number(width), height: Number(height), inner: inner.trim() };
};

const escapeAttribute = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

export const getFigureCanvasClass = (width: number) => (
  width <= 400 ? 'reading-figure-canvas reading-figure-canvas--compact' : 'reading-figure-canvas'
);

/** The `<svg>` element ArticleFigure renders, for the static renderer in the build script. */
export const renderFigureSvgHtml = (svg: FigureSvg, alt: string): string => (
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${svg.viewBox}" width="${svg.width}" height="${svg.height}" role="img" aria-label="${escapeAttribute(alt)}">${svg.inner}</svg>`
);

/**
 * The Markdown with each figure line replaced by its description, for the
 * raw `.md` export and other text-only outputs where the SVG path means nothing.
 */
export const describeFiguresAsText = (markdown: string): string => bodyLines(markdown)
  .map(line => {
    const figure = line.inFence ? null : parseFigureLine(line.text);
    if (!figure) return line.text;
    return `_Figure: ${figure.alt}${figure.caption ? ` ${figure.caption}` : ''}_`;
  })
  .join('\n');

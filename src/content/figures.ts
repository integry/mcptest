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
// not of the article or the caption. Mobile art has its own composition.
type DiagramLabel = readonly [text: string, x: number, y: number, compactX: number, compactY: number];
const DIAGRAM_LABELS: Record<string, readonly DiagramLabel[]> = {
  'deploy-remote-mcp-server-on-fly-io/fly-service-routing': [
    ['MCP client', 14, 67, 12, 68],
    ['HTTPS :443', 27, 44, 26, 40],
    ['Fly Proxy', 41, 69, 41, 70],
    ['/healthz probe', 57, 27, 57, 20],
    ['App Machines', 78, 78, 79, 80],
  ],
  'deploy-remote-mcp-server-on-google-cloud-run/tls-boundary': [
    ['MCP client', 14, 69, 13, 69],
    ['Public HTTPS', 34, 43, 33, 42],
    ['Cloud Run edge', 63, 28, 63, 26],
    ['HTTP', 77, 43, 79, 43],
    ['Container', 88, 72, 89, 73],
  ],
  'deploy-remote-mcp-server-on-vercel/vercel-rewrite': [
    ['Vercel', 15, 62, 14, 62],
    ['MCP function', 67, 66, 68, 67],
  ],
  'mcp-406-not-acceptable-415-and-405/request-status': [
    ['Method / URL', 68, 27, 69, 23],
    ['Accept', 68, 45, 69, 41],
    ['Content-Type', 68, 63, 69, 59],
  ],
  'mcp-server-connected-but-no-tools/trace-tool-discovery': [
    ['tools/list', 31, 65, 30, 65],
    ['No call', 65, 24, 66, 23],
    ['Error response', 65, 42, 66, 41],
    ['Empty list', 65, 59, 66, 59],
  ],
  'convert-local-stdio-mcp-server-to-remote/state-boundary': [
    ['Local stdio', 29, 15, 29, 15],
    ['Remote HTTP', 74, 15, 75, 12],
    ['Process per client', 29, 87, 29, 89],
    ['State per user', 74, 87, 74, 91],
  ],
  'how-to-vet-an-mcp-server/limited-pilot': [
    ['Scope access', 25, 34, 24, 33],
    ['Synthetic-data pilot', 46, 75, 46, 78],
    ['Document decision', 79, 33, 79, 32],
  ],
  'make-mcp-server-discoverable/discovery-start-points': [
    ['Server Card', 53, 19, 53, 19],
    ['AI Catalog', 62, 40, 62, 41],
    ['MCP Registry', 64, 62, 65, 63],
  ],
  'mcp-long-running-tools/task-or-job': [
    ['Tasks extension', 61, 25, 62, 23],
    ['Start + status tools', 62, 83, 62, 85],
  ],
  'mcp-server-authentication-patterns/choose-credential': [
    ['API key', 66, 23, 66, 23],
    ['Static bearer', 69, 41, 69, 41],
    ['OAuth sign-in', 68, 61, 68, 62],
  ],
  'mcp-tool-errors-agents-can-act-on/failure-channel': [
    ['Malformed request', 36, 20, 35, 18],
    ['JSON-RPC error', 77, 29, 76, 29],
    ['Valid request', 32, 54, 31, 51],
    ['Tool error result', 69, 84, 69, 87],
  ],
  'remote-mcp-server-401-unauthorized/challenge-or-rejection': [
    ['No token: OAuth discovery', 73, 21, 72, 20],
    ['Rejected retry: check token and proxy', 57, 84, 56, 86],
  ],
  'should-you-build-mcp-server/distribution-choice': [
    ['Consumers', 19, 67, 18, 68],
    ['HTTP API', 66, 18, 67, 16],
    ['Direct call / plugin', 64, 36, 61, 35],
    ['MCP', 51, 79, 51, 83],
    ['Compatible hosts', 82, 86, 81, 89],
  ],
  'test-mcp-server-with-curl-and-postman/choose-curl-sequence': [
    ['Stateless HTTP', 47, 14, 47, 13],
    ['Stateful 2025', 48, 86, 48, 89],
  ],
  'which-mcp-tool-changes-break-clients/compatibility-choices': [
    ['Add optional input', 73, 20, 72, 19],
    ['Rename a tool', 73, 40, 73, 38],
    ['Schema change', 73, 60, 73, 57],
  ],
};
export const rasterDiagramLabels = (slug: string, name: string) =>
  DIAGRAM_LABELS[`${slug}/${name}`] ?? [];
export const rasterDiagramLabelStyle = ([, x, y, compactX, compactY]: DiagramLabel) => ({
  '--label-x': `${x}%`, '--label-y': `${y}%`,
  '--label-compact-x': `${compactX}%`, '--label-compact-y': `${compactY}%`,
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

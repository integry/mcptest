import InlineTestForm from './InlineTestForm';
import React, { useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { splitAtComponentMarker } from '../../content/contentModel';
import { extractSegmentHeadingIds, remarkHeadingIds } from '../../content/outline';
import { parseFigureSrc, RASTER_WIDTH, RASTER_HEIGHT, RASTER_COMPACT_WIDTH, RASTER_COMPACT_HEIGHT, RASTER_COMPACT_MEDIA, rasterFigurePath, rasterDiagramLabels, rasterDiagramLabelStyle } from '../../content/figures';
import ArticleFigure from './ArticleFigure';
import CodeBlock from './CodeBlock';
import { getSiteRelativePath } from '../../content/siteUrl';

const markdownComponents: Components = {
  a: ({ href = '', children, node: _node, ...props }) => {
    const sitePath = getSiteRelativePath(href);
    if (sitePath) {
      return <Link to={sitePath}>{children}</Link>;
    }
    if (href.startsWith('#')) {
      return <a href={href} {...props}>{children}</a>;
    }
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
        {children}
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    );
  },
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  // A figure line parses as a paragraph holding one image; <figure> may not sit inside <p>.
  p: ({ children, node, ...props }) => {
    const only = node?.children.length === 1 ? node.children[0] : undefined;
    const src = only?.type === 'element' && only.tagName === 'img' ? String(only.properties.src ?? '') : '';
    return parseFigureSrc(src) ? <>{children}</> : <p {...props}>{children}</p>;
  },
  img: ({ src, alt = '', title, node: _node, ...props }) => {
    const figure = typeof src === 'string' ? parseFigureSrc(src) : null;
    if (figure?.raster) {
      const labels = rasterDiagramLabels(figure.slug, figure.name);
      return (
        <figure className="reading-figure reading-figure--image">
          <div className="reading-diagram">
            <picture>
              <source media={RASTER_COMPACT_MEDIA} srcSet={rasterFigurePath(figure.slug, figure.name, true)} width={RASTER_COMPACT_WIDTH} height={RASTER_COMPACT_HEIGHT} />
              <img src={rasterFigurePath(figure.slug, figure.name)} alt={alt} width={RASTER_WIDTH} height={RASTER_HEIGHT} loading="lazy" decoding="async" />
            </picture>
            {labels.length > 0 && (
              <div className="reading-diagram-labels" aria-hidden="true">
                {labels.map(label => (
                  <span key={label[0]} style={rasterDiagramLabelStyle(label) as React.CSSProperties}>{label[0]}</span>
                ))}
              </div>
            )}
          </div>
          {title && <figcaption>{title}</figcaption>}
        </figure>
      );
    }
    return figure
      ? <ArticleFigure slug={figure.slug} name={figure.name} alt={alt} caption={title} />
      : <img src={src} alt={alt} title={title} {...props} />;
  },
  table: ({ children, node: _node, ...props }) => (
    <div className="reading-table">
      <table {...props}>{children}</table>
    </div>
  ),
};

export interface ArticleMarkdownProps {
  content: string;
  /** Component inserted at the `<!-- component -->` marker, or after the body when no marker exists. */
  embedded?: React.ReactNode;
  inlineTest?: boolean;
}

const ArticleMarkdown: React.FC<ArticleMarkdownProps> = ({ content, embedded, inlineTest }) => {
  // Heading ids are precomputed per segment so each Markdown processing run is
  // deterministic: StrictMode re-invoking ReactMarkdown with the same plugins
  // must not allocate `-2` suffixes the outline never links to.
  const { segments, plugins } = useMemo(() => {
    const segments = splitAtComponentMarker(content);
    const headingIds = extractSegmentHeadingIds(content);
    return {
      segments,
      plugins: segments.map((_segment, index) => [remarkGfm, remarkHeadingIds(headingIds[index] ?? [])]),
    };
  }, [content]);

  let codeIndex = 0;
  const components = { ...markdownComponents, pre: ({ children }: { children?: React.ReactNode }) => {
    const first = codeIndex++ === 0;
    return <><CodeBlock>{children}</CodeBlock>{inlineTest && first && <InlineTestForm id="guide-early-test" />}</>;
  } };
  return (
    <>
      {segments.map((segment, index) => (
        <React.Fragment key={index}>
          {index > 0 && embedded}
          {segment.markdown && (
            <ReactMarkdown remarkPlugins={plugins[index]} components={components}>
              {segment.markdown}
            </ReactMarkdown>
          )}
        </React.Fragment>
      ))}
      {segments.length === 1 && embedded}
    </>
  );
};

export default ArticleMarkdown;

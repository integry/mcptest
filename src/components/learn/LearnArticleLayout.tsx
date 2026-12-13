import GuideServers from './GuideServers';
import InlineTestForm from './InlineTestForm';
import { showInlineTest } from '../../utils/guideNextSteps';
import { enhanceEngagement } from '../../utils/pageEngagement';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LearnArticleSummary } from '../../content/learnRegistry';
import {
  CONTENT_LEVEL_LABELS,
  getLearnArticleNeighbors,
  getRelatedLearnArticles,
  getTrack,
} from '../../content/learnRegistry';
import type { OutlineHeading } from '../../content/outline';
import { consumeStaticPageEvent, trackEvent, trackGuideLinkClick } from '../../utils/analytics';
import { formatReviewedDate } from './articleFormatting';
import { getSiteRelativePath } from '../../content/siteUrl';
import './ReadingLayout.css';

interface OutlineSection {
  heading: OutlineHeading;
  children: OutlineHeading[];
}

function ArticleOutline({ outline, active }: { outline: readonly OutlineHeading[]; active?: string }) {
  const sections: OutlineSection[] = [];
  for (const heading of outline) {
    const parent = sections[sections.length - 1];
    if (heading.level === 3 && parent?.heading.level === 2) parent.children.push(heading);
    else sections.push({ heading, children: [] });
  }

  const link = (heading: OutlineHeading) => (
    <a href={`#${heading.id}`} aria-current={active === heading.id ? 'location' : undefined}>{heading.text}</a>
  );

  return (
    <ol>
      {sections.map(({ heading, children }) => (
        <li key={heading.id} className={heading.level === 3 ? 'reading-outline-sub' : undefined}>
          {link(heading)}
          {children.length > 0 && (
            <details className="reading-subsections">
              <summary aria-label={`Subsections of ${heading.text}`}>
                <i className="bi bi-chevron-down" aria-hidden="true" />
              </summary>
              <ol>
                {children.map(child => <li key={child.id} className="reading-outline-sub">{link(child)}</li>)}
              </ol>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}

interface LearnArticleLayoutProps {
  article: LearnArticleSummary;
  /** The h2 and h3 entries of the "On this page" outline. */
  outline: readonly OutlineHeading[];
  /** The `.reading-prose` element holding the article body. */
  prose: React.ReactNode;
  /** False while the body is still loading; a `#section` scrolls once it is in place. */
  bodyReady?: boolean;
}

const LearnArticleLayout: React.FC<LearnArticleLayoutProps> = ({ article, outline, prose, bodyReady = true }) => {
  const related = getRelatedLearnArticles(article);
  const { previous, next } = getLearnArticleNeighbors(article);
  const track = getTrack(article.track);
  const articleRef = useRef<HTMLElement>(null);
  const [activeHeading, setActiveHeading] = useState(outline[0]?.id);

  useEffect(() => {
    if (!bodyReady) return;
    const scroller = articleRef.current?.closest<HTMLElement>('.main-content');
    if (!scroller) return;
    const headings = outline.map(({ id }) => document.getElementById(id)).filter((heading): heading is HTMLElement => Boolean(heading));
    let frame = 0;
    const update = () => {
      const top = scroller.getBoundingClientRect().top + 48;
      let current = headings[0]?.id;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top > top) break;
        current = heading.id;
      }
      setActiveHeading(current);
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [article.slug, outline, bodyReady]);
  const navigate = useNavigate();
  useEffect(() => articleRef.current ? enhanceEngagement(articleRef.current, false, navigate) : undefined, [article.slug, navigate]);

  useEffect(() => {
    // The static page already reported the view it was loaded with.
    if (consumeStaticPageEvent(`guide_view:${article.slug}`)) return;
    trackEvent('guide_view', { slug: article.slug, track: article.track });
  }, [article.slug, article.track]);

  return (
    <div className="reading-shell">
      <article
        className="reading-article"
        aria-labelledby="reading-title"
        data-article-slug={article.slug}
        ref={articleRef}
        onClick={trackGuideLinkClick(article.slug)}
      >
        <nav className="reading-breadcrumb" aria-label="Breadcrumb">
          <Link to="/learn">Learn</Link>
          {track && (
            <>
              <span aria-hidden="true">/</span>
              <Link to={`/learn#track-${track.id}`}>{track.label}</Link>
            </>
          )}
          <span aria-current="page" className="visually-hidden">{article.title}</span>
        </nav>

        <header className="reading-header">
          <h1 id="reading-title">{article.title}</h1>
          <p className="reading-summary">{article.summary}</p>
          <p className="reading-meta">
            <span>{CONTENT_LEVEL_LABELS[article.level]}</span>
            <span aria-hidden="true">·</span>
            <span>{article.readingTimeMinutes} min read</span>
            <span aria-hidden="true">·</span>
            <span>
              Last reviewed <time dateTime={article.lastReviewed}>{formatReviewedDate(article.lastReviewed)}</time>
            </span>
          </p>
        </header>

        {outline.length > 0 && (
          <details className="reading-outline-inline" key={article.slug}>
            <summary>On this page</summary>
            <nav aria-label="On this page">
              <ArticleOutline outline={outline} active={activeHeading} />
            </nav>
          </details>
        )}

        {prose}

        <footer className="reading-footer">
          {showInlineTest(article) && <InlineTestForm />}
          {(previous || next) && (
            <nav className="reading-pager" aria-label={track ? `${track.label} track` : 'Track'}>
              {previous ? (
                <Link className="reading-pager-link reading-pager-previous" to={previous.path} rel="prev">
                  <span className="reading-pager-label">Previous</span>
                  <span className="reading-pager-title">{previous.title}</span>
                </Link>
              ) : <span />}
              {next ? (
                <Link className="reading-pager-link reading-pager-next" to={next.path} rel="next">
                  <span className="reading-pager-label">Next in this track</span>
                  <span className="reading-pager-title">{next.title}</span>
                  <span className="reading-related-summary">{next.summary}</span>
                </Link>
              ) : <span />}
            </nav>
          )}

          <GuideServers article={article} />

          {related.length > 0 && (
            <section className="reading-related" aria-labelledby="related-guides-heading">
              <h2 id="related-guides-heading">Related guides</h2>
              <ul>
                {related.map(item => (
                  <li key={item.slug}>
                    <Link to={item.path}>{item.title}</Link>
                    <span className="reading-related-summary">{item.summary}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="reading-sources" aria-labelledby="article-sources-heading">
            <h2 id="article-sources-heading">Sources</h2>
            <ul>
              {article.sourceLinks.map(source => {
                const sitePath = getSiteRelativePath(source.url);
                return (
                  <li key={source.url}>
                    {sitePath ? (
                      <Link to={sitePath}>{source.title}</Link>
                    ) : (
                      <a href={source.url} target="_blank" rel="noopener noreferrer">
                        {source.title}
                        <span className="visually-hidden"> (opens in a new tab)</span>
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <p className="reading-reviewed">
            Last reviewed <time dateTime={article.lastReviewed}>{formatReviewedDate(article.lastReviewed)}</time>
          </p>
        </footer>
      </article>

      {outline.length > 0 && (
        <aside key={article.slug} className="reading-outline" aria-labelledby="reading-outline-title">
          <p className="reading-outline-title" id="reading-outline-title">On this page</p>
          <nav aria-labelledby="reading-outline-title">
            <ArticleOutline outline={outline} active={activeHeading} />
          </nav>
        </aside>
      )}
    </div>
  );
};

export default LearnArticleLayout;

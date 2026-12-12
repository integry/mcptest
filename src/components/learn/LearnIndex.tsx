import React from 'react';
import { Link } from 'react-router-dom';
import {
  CONTENT_LEVEL_LABELS,
  getLearnArticle,
  LEARN_ARTICLES,
  LEARN_INDEX_METADATA,
  TRACK_NAVIGATION,
} from '../../content/learnRegistry';
import GuideSearch from './GuideSearch';
import './ReadingLayout.css';

const startingPoints = [
  { slug: 'connect-remote-mcp-server', label: 'Connect a server', icon: 'bi-plug' },
  { slug: 'testing-guide', label: 'Test your implementation', icon: 'bi-terminal' },
  { slug: 'troubleshooting', label: 'Diagnose an error', icon: 'bi-wrench-adjustable' },
];

const LearnIndex: React.FC = () => (
  <div className="reading-shell reading-shell-index">
    <div className="reading-article learn-index" aria-labelledby="learn-index-title">
      <header className="reading-header">
        <p className="learn-library-label">Guide library <span> / </span>{LEARN_ARTICLES.length} guides</p>
        <h1 id="learn-index-title">{LEARN_INDEX_METADATA.title}</h1>
        <p className="reading-summary">{LEARN_INDEX_METADATA.summary}</p>
        <GuideSearch idPrefix="learn-index" variant="page" shortcutEnabled shortcutPriority={1} />
      </header>

      <nav className="learn-start" aria-label="Start with a task">
        {startingPoints.map(({ slug, label, icon }) => {
          const article = getLearnArticle(slug);
          return article && (
            <Link key={slug} to={article.path}>
              <i className={`bi ${icon}`} aria-hidden="true" />
              <span>{label}</span>
              <i className="bi bi-arrow-up-right" aria-hidden="true" />
            </Link>
          );
        })}
      </nav>

      <div className="learn-directory">
        <nav className="learn-track-jumps" aria-label="Guide categories">
          {TRACK_NAVIGATION.map(track => (
            <a key={track.id} href={`#track-${track.id}`}>{track.label}</a>
          ))}
        </nav>

        <div className="learn-track-grid">
          {TRACK_NAVIGATION.map(track => (
            <section
              className="learn-track"
              id={`track-${track.id}`}
              key={track.id}
              aria-labelledby={`track-${track.id}-title`}
            >
              <h2 id={`track-${track.id}-title`}>{track.label}</h2>
              <p className="learn-track-description">{track.description}</p>
              <ol className="learn-track-list">
                {track.items.map(item => (
                  <li className="learn-track-item" key={item.slug}>
                    <Link className="learn-track-item-link" to={item.path}>
                      <span className="learn-track-item-title">{item.title}<span aria-hidden="true"> →</span></span>
                      <p className="learn-track-item-summary">{item.summary}</p>
                      <p className="learn-track-item-meta">
                        <span>{item.readingTimeMinutes} min read</span>
                        <span aria-hidden="true">·</span>
                        <span>{CONTENT_LEVEL_LABELS[item.level]}</span>
                      </p>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      </div>
    </div>
  </div>
);

export default LearnIndex;

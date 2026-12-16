import React from 'react';
import { Link } from 'react-router-dom';
import {
  getLearnArticle,
  LEARN_ARTICLES,
  LEARN_INDEX_METADATA,
} from '../../content/learnRegistry';
import { groupGuides } from '../../content/guideTopics';
import GuideSearch from './GuideSearch';
import './ReadingLayout.css';
import './GuideDirectory.css';

const topics = groupGuides(LEARN_ARTICLES);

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
          {topics.map(track => (
            <a key={track.id} href={`#track-${track.id}`}>
              <i className={`bi ${track.icon}`} aria-hidden="true" />
              {track.label}
            </a>
          ))}
        </nav>

        <div className="learn-track-grid">
          {topics.map(track => (
            <section
              className="learn-track"
              id={`track-${track.id}`}
              tabIndex={-1}
              key={track.id}
              aria-labelledby={`track-${track.id}-title`}
            >
              <h2 id={`track-${track.id}-title`}>
                <i className={`bi ${track.icon}`} aria-hidden="true" />
                {track.label}
              </h2>
              <ol className="learn-track-list">
                {track.items.map(item => (
                  <li className="learn-track-item" key={item.slug}>
                    <Link className="learn-track-item-link" to={item.path} title={item.title}>
                      <span className="learn-track-item-title">{item.navTitle}</span>
                      <span className="learn-track-item-meta">{item.readingTimeMinutes} min</span>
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

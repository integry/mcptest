import React, { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface Props {
  view: 'catalog' | 'server profile';
  href: string;
  children: ReactNode;
}

/** A rejected route chunk must not unmount the workspace or live Inspector.
 * React.lazy caches rejections; a fresh document is the reliable retry. Open
 * that document separately so the current connection and result stay intact. */
export default class CatalogRouteBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    const { view, href } = this.props;
    return <section className="alert alert-warning" role="alert">
      <h1 className="h5">Could not load the {view}</h1>
      <p>Open a fresh copy in a new tab without reloading your current workspace.</p>
      <div className="d-flex flex-wrap gap-2">
        <Link to="/" className="btn btn-outline-secondary">Back to Playground</Link>
        <a href={href} target="_blank" rel="noopener noreferrer" className="btn btn-primary">Open in new tab</a>
      </div>
    </section>;
  }
}

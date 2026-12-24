import React from 'react';
import type { CatalogServer } from '../types/catalog';
import { getCatalogServerById } from '../utils/catalogUtils';
import ServerProfileView from './ServerProfileView';

// The full observed inventory is only imported on a profile route. The
// synchronous ServerProfileView stays usable by the static rendering tests.
export default function ServerProfileRoute({ serverId, onTestServer }: {
  serverId?: string;
  onTestServer: (server: CatalogServer) => void;
}) {
  return <ServerProfileView server={serverId ? getCatalogServerById(serverId) : undefined} onTestServer={onTestServer} />;
}

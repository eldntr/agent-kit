import React from 'react';
import { Search } from 'lucide-react';
import type { McpServerBase } from '../../../shared';
import { Badge, Button, EmptyState } from '../../ui';
import styles from './mcp.module.css';

interface McpCatalogTabProps {
  catalog: McpServerBase[];
  activeMcpNames: string[];
  searchFilter: string;
  categoryFilter: string;
  onSearchChange: (val: string) => void;
  onCategoryChange: (val: string) => void;
  onToggleActive: (server: McpServerBase) => void;
}

export default function McpCatalogTab({
  catalog,
  activeMcpNames,
  searchFilter,
  categoryFilter,
  onSearchChange,
  onCategoryChange,
  onToggleActive,
}: McpCatalogTabProps) {
  const q = searchFilter.trim().toLowerCase();
  const filtered = catalog.filter((item) => {
    const label = (item.label || item.name || '').toLowerCase();
    const desc = (item.description || '').toLowerCase();
    const cat = item.category || 'general';
    const matchSearch = !q || label.includes(q) || desc.includes(q);
    const matchCat = categoryFilter === 'all' || cat === categoryFilter;
    return matchSearch && matchCat;
  });

  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.searchBox}>
          <Search size={14} className={styles.searchIcon} />
          <input
            type="text"
            placeholder="Search connectors (Trading, DB, Research)..."
            value={searchFilter}
            onChange={(e) => onSearchChange(e.target.value)}
            className={styles.searchInput}
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => onCategoryChange(e.target.value)}
          className={styles.filterSelect}
        >
          <option value="all">All Categories</option>
          <option value="trading">Trading &amp; Finance</option>
          <option value="developer">Developer &amp; Code</option>
          <option value="database">Database &amp; Query</option>
          <option value="research">Research &amp; Data</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching connectors"
          description="No MCP connectors match your current filter."
        />
      ) : (
        <div className={styles.catalogGrid}>
          {filtered.map((item) => {
            const isActive = activeMcpNames.includes(item.name);
            return (
              <div
                key={item.name}
                className={`${styles.catalogCard} ${
                  isActive ? styles.catalogCardActive : ''
                }`.trim()}
              >
                <div>
                  <div className={styles.cardHeader}>
                    <span className={styles.cardTitle}>
                      {item.label || item.name}
                    </span>
                    <Badge mono>{(item.category || 'general').toUpperCase()}</Badge>
                  </div>
                  <p className={styles.cardDesc}>
                    {item.description || 'MCP connector endpoint'}
                  </p>
                  {item.tools_preview && item.tools_preview.length > 0 && (
                    <div className={styles.toolsPreview}>
                      {item.tools_preview.map((tp) => (
                        <span key={tp} className={styles.toolChip}>
                          {tp}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className={styles.cardFooter}>
                  <span className={styles.urlText} title={item.url}>
                    {item.url}
                  </span>
                  <Button
                    variant={isActive ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => onToggleActive(item)}
                  >
                    {isActive ? 'Active' : 'Enable'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

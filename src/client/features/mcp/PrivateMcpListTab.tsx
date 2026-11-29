import React from 'react';
import { Globe, Lock, Plus, Trash2 } from 'lucide-react';
import type { CustomMcpServer } from '../../../shared';
import { Badge, Button, EmptyState } from '../../ui';
import styles from './mcp.module.css';

interface PrivateMcpListTabProps {
  customMcps: CustomMcpServer[];
  activeMcpNames: string[];
  onToggleActive: (mcp: CustomMcpServer) => void;
  onDelete: (name: string) => void;
  onAddNew: () => void;
}

export default function PrivateMcpListTab({
  customMcps,
  activeMcpNames,
  onToggleActive,
  onDelete,
  onAddNew,
}: PrivateMcpListTabProps) {
  return (
    <>
      <div className={styles.sectionHeader}>
        <div>
          <h3 className={styles.sectionTitle}>
            Private MCP Connectors ({customMcps.length})
          </h3>
          <p className={styles.sectionSubtitle}>
            Stored locally for your workspace sessions
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={onAddNew}>
          <Plus size={13} /> Add Connector
        </Button>
      </div>

      {customMcps.length === 0 ? (
        <EmptyState
          icon={<Lock size={24} />}
          title="No private MCP connectors"
          description="Register an internal SSE or Streamable HTTP MCP endpoint for local databases, custom scripts, or private APIs."
          action={
            <Button variant="secondary" size="sm" onClick={onAddNew}>
              Register First MCP
            </Button>
          }
        />
      ) : (
        <div className={styles.listStack}>
          {customMcps.map((mcp) => {
            const isActive = activeMcpNames.includes(mcp.name);
            return (
              <div
                key={mcp.name}
                className={`${styles.privateRow} ${
                  isActive ? styles.privateRowActive : ''
                }`.trim()}
              >
                <div className={styles.privateInfo}>
                  <div className={styles.privateTitleRow}>
                    <span className={styles.privateTitle}>
                      {mcp.label || mcp.name}
                    </span>
                    <Badge mono>
                      {mcp.is_public ? (
                        <>
                          <Globe size={10} /> Public
                        </>
                      ) : (
                        <>
                          <Lock size={10} /> Private
                        </>
                      )}
                    </Badge>
                  </div>
                  <div className={styles.urlText}>{mcp.url}</div>
                </div>

                <div className={styles.privateActions}>
                  <Button
                    variant={isActive ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => onToggleActive(mcp)}
                  >
                    {isActive ? 'Active' : 'Activate'}
                  </Button>
                  <Button
                    variant="danger"
                    size="icon"
                    onClick={() => onDelete(mcp.name)}
                    title="Delete MCP"
                    aria-label="Delete MCP"
                  >
                    <Trash2 size={14} />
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

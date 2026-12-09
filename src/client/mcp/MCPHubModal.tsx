import type React from 'react';
import { useEffect, useState } from 'react';
import { Cpu, Globe, Lock, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { CustomMcpServer, McpServerBase, McpVerifyResult } from '../../shared';
import { mcpApi } from '../api';
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  Select,
  Tabs,
  type TabOption,
} from '../ui';

type McpHubTab = 'catalog' | 'private' | 'add';

const INITIAL_FORM = {
  name: '',
  label: '',
  url: '',
  transport: 'sse' as 'sse' | 'streamable_http',
  authHeader: '',
  category: 'general',
  isPublic: false,
  description: '',
};

export default function MCPHubModal({
  isOpen,
  onClose,
  customMcps,
  onSaveCustomMcp,
  onDeleteCustomMcp,
  onToggleMcpActive,
  activeMcpNames = [],
}: {
  isOpen: boolean;
  onClose: () => void;
  customMcps: CustomMcpServer[];
  onSaveCustomMcp: (mcp: CustomMcpServer) => void;
  onDeleteCustomMcp: (name: string) => void;
  onToggleMcpActive: (mcp: McpServerBase) => void;
  activeMcpNames?: string[];
}) {
  const [activeTab, setActiveTab] = useState<McpHubTab>('catalog');
  const [catalog, setCatalog] = useState<McpServerBase[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [form, setForm] = useState(INITIAL_FORM);
  const [formError, setFormError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<McpVerifyResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const ctrl = new AbortController();
    mcpApi
      .getMcpCatalog(ctrl.signal)
      .then((d) => setCatalog(d.catalog ?? d.servers ?? []))
      .catch(() => {});
    return () => ctrl.abort();
  }, [isOpen]);

  const buildMcpPayload = (): CustomMcpServer => ({
    name: form.name.trim().toLowerCase().replace(/\s+/g, '_'),
    label: form.label.trim() || form.name.trim(),
    url: form.url.trim(),
    transport: form.transport,
    headers: form.authHeader.trim() ? { Authorization: form.authHeader.trim() } : undefined,
    category: form.category,
    is_public: form.isPublic,
    description: form.description.trim() || 'Custom MCP Connector',
    is_custom: true,
    tools_preview: verifyResult?.tools?.map((t) => t.name) || [],
  });

  const handleVerify = async () => {
    setFormError('');
    if (!form.url.trim() || !form.name.trim()) {
      setFormError('Connector slug and endpoint URL are required.');
      return;
    }
    setIsVerifying(true);
    setVerifyResult(null);
    try {
      setVerifyResult(await mcpApi.verifyMcpServer(buildMcpPayload()));
    } catch (err) {
      setVerifyResult({
        status: 'error',
        message: err instanceof Error ? `Connection failed: ${err.message}` : 'Connection failed',
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!form.url.trim() || !form.name.trim()) {
      setFormError('Connector slug and endpoint URL are required.');
      return;
    }
    onSaveCustomMcp(buildMcpPayload());
    setForm(INITIAL_FORM);
    setVerifyResult(null);
    setActiveTab('private');
  };

  const q = searchFilter.trim().toLowerCase();
  const filteredCatalog = catalog.filter((item) => {
    const matchSearch =
      !q ||
      (item.label || item.name || '').toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q);
    const matchCat = categoryFilter === 'all' || (item.category || 'general') === categoryFilter;
    return matchSearch && matchCat;
  });

  const tabs: ReadonlyArray<TabOption<McpHubTab>> = [
    { id: 'catalog', label: `Catalog (${catalog.length})` },
    { id: 'private', label: `Private (${customMcps.length})`, icon: <Lock size={12} /> },
    { id: 'add', label: 'Add New', icon: <Plus size={13} /> },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="MCP Hub & Custom Connectors"
      subtitle="Attach public catalog servers or register private MCP endpoints"
      icon={<Cpu size={16} />}
      size="lg"
      subHeader={<Tabs items={tabs} activeId={activeTab} onChange={setActiveTab} />}
    >
      {activeTab === 'catalog' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-52">
              <Search
                size={14}
                className="absolute top-1/2 left-3 -translate-y-1/2 text-zinc-500"
              />
              <Input
                type="text"
                placeholder="Search connectors (Trading, DB, Research)..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="pl-8"
              />
            </div>
            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-48"
            >
              <option value="all">All Categories</option>
              <option value="trading">Trading &amp; Finance</option>
              <option value="developer">Developer &amp; Code</option>
              <option value="database">Database &amp; Query</option>
              <option value="research">Research &amp; Data</option>
            </Select>
          </div>

          {!filteredCatalog.length ? (
            <EmptyState
              title="No matching connectors"
              description="No MCP connectors match your current filter."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredCatalog.map((item) => {
                const active = activeMcpNames.includes(item.name);
                return (
                  <div
                    key={item.name}
                    className={`flex flex-col justify-between gap-3 rounded-lg border p-3.5 ${
                      active
                        ? 'border-emerald-500/40 bg-zinc-900/70'
                        : 'border-zinc-800 bg-zinc-950/60'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-zinc-100">
                          {item.label || item.name}
                        </span>
                        <Badge mono>{(item.category || 'general').toUpperCase()}</Badge>
                      </div>
                      <p className="text-xs text-zinc-400">
                        {item.description || 'MCP connector endpoint'}
                      </p>
                      {item.tools_preview?.length ? (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {item.tools_preview.map((tp) => (
                            <span
                              key={tp}
                              className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
                            >
                              {tp}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2">
                      <span
                        className="truncate font-mono text-[11px] text-zinc-500"
                        title={item.url}
                      >
                        {item.url}
                      </span>
                      <Button
                        variant={active ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => onToggleMcpActive(item)}
                      >
                        {active ? 'Active' : 'Enable'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'private' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Private MCP Connectors ({customMcps.length})
              </h3>
              <p className="text-xs text-zinc-500">Stored locally for your workspace sessions</p>
            </div>
            <Button variant="primary" size="sm" onClick={() => setActiveTab('add')}>
              <Plus size={13} /> Add Connector
            </Button>
          </div>
          {!customMcps.length ? (
            <EmptyState
              icon={<Lock size={24} />}
              title="No private MCP connectors"
              description="Register an internal SSE or Streamable HTTP MCP endpoint for custom APIs."
              action={
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('add')}>
                  Register First MCP
                </Button>
              }
            />
          ) : (
            <div className="space-y-2">
              {customMcps.map((mcp) => {
                const active = activeMcpNames.includes(mcp.name);
                return (
                  <div
                    key={mcp.name}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 ${
                      active
                        ? 'border-emerald-500/40 bg-zinc-900/60'
                        : 'border-zinc-800 bg-zinc-950/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-zinc-100">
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
                      <div className="truncate font-mono text-[11px] text-zinc-500">{mcp.url}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant={active ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => onToggleMcpActive(mcp)}
                      >
                        {active ? 'Active' : 'Activate'}
                      </Button>
                      <Button
                        variant="danger"
                        size="icon"
                        onClick={() => onDeleteCustomMcp(mcp.name)}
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
        </div>
      )}

      {activeTab === 'add' && (
        <form onSubmit={handleSave} className="space-y-3">
          <AlertBanner variant="error" message={formError} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>Identifier / Slug *</FieldLabel>
              <Input
                mono
                required
                placeholder="e.g. my_postgres_db"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div>
              <FieldLabel>Display Label *</FieldLabel>
              <Input
                placeholder="e.g. PostgreSQL Warehouse"
                value={form.label}
                onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <FieldLabel>Server Endpoint URL *</FieldLabel>
            <Input
              type="url"
              mono
              required
              placeholder="http://localhost:8008/mcp/sse"
              value={form.url}
              onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>Transport</FieldLabel>
              <Select
                value={form.transport}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    transport: e.target.value as 'sse' | 'streamable_http',
                  }))
                }
              >
                <option value="sse">SSE (Server-Sent Events)</option>
                <option value="streamable_http">Streamable HTTP</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Category</FieldLabel>
              <Select
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
              >
                <option value="trading">Trading &amp; Crypto</option>
                <option value="developer">Developer &amp; DevOps</option>
                <option value="database">Database &amp; Query</option>
                <option value="research">Research &amp; Science</option>
                <option value="general">General</option>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>Auth Header (Optional)</FieldLabel>
              <Input
                type="password"
                mono
                placeholder="Bearer sk-..."
                value={form.authHeader}
                onChange={(e) => setForm((p) => ({ ...p, authHeader: e.target.value }))}
              />
            </div>
            <div>
              <FieldLabel>Visibility</FieldLabel>
              <div className="flex items-center gap-4 pt-2 text-xs text-zinc-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="mcp-vis"
                    checked={!form.isPublic}
                    onChange={() => setForm((p) => ({ ...p, isPublic: false }))}
                  />
                  <Lock size={12} /> Private
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="mcp-vis"
                    checked={form.isPublic}
                    onChange={() => setForm((p) => ({ ...p, isPublic: true }))}
                  />
                  <Globe size={12} /> Public
                </label>
              </div>
            </div>
          </div>
          <div>
            <FieldLabel>Description</FieldLabel>
            <Input
              placeholder="Short description of provided tools..."
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>
          {verifyResult && (
            <AlertBanner
              variant={verifyResult.status === 'online' ? 'success' : 'error'}
              message={verifyResult.message}
            />
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={handleVerify} disabled={isVerifying}>
              <RefreshCw size={13} className={isVerifying ? 'animate-spin' : undefined} />
              <span>{isVerifying ? 'Testing...' : 'Test Connection'}</span>
            </Button>
            <Button type="submit" variant="primary">
              Save &amp; Register
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

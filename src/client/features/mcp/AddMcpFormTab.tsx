import React from 'react';
import { Globe, Lock, RefreshCw } from 'lucide-react';
import type { McpVerifyResult } from '../../../shared';
import { AlertBanner, Button, FieldLabel, Input, Select } from '../../ui';
import styles from './mcp.module.css';

export interface AddMcpFormValues {
  name: string;
  label: string;
  url: string;
  transport: 'sse' | 'streamable_http';
  authHeader: string;
  category: string;
  isPublic: boolean;
  description: string;
}

interface AddMcpFormTabProps {
  values: AddMcpFormValues;
  isVerifying: boolean;
  verifyResult: McpVerifyResult | null;
  formError: string;
  onChange: (patch: Partial<AddMcpFormValues>) => void;
  onVerify: () => void;
  onSave: (e: React.FormEvent) => void;
}

export default function AddMcpFormTab({
  values,
  isVerifying,
  verifyResult,
  formError,
  onChange,
  onVerify,
  onSave,
}: AddMcpFormTabProps) {
  return (
    <form onSubmit={onSave} className={styles.formStack}>
      <AlertBanner variant="error" message={formError} />

      <div className={styles.formGrid2}>
        <div>
          <FieldLabel>Identifier / Slug *</FieldLabel>
          <Input
            type="text"
            mono
            required
            placeholder="e.g. my_postgres_db"
            value={values.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </div>
        <div>
          <FieldLabel>Display Label *</FieldLabel>
          <Input
            type="text"
            placeholder="e.g. PostgreSQL Warehouse"
            value={values.label}
            onChange={(e) => onChange({ label: e.target.value })}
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
          value={values.url}
          onChange={(e) => onChange({ url: e.target.value })}
        />
      </div>

      <div className={styles.formGrid2}>
        <div>
          <FieldLabel>Transport</FieldLabel>
          <Select
            value={values.transport}
            onChange={(e) =>
              onChange({
                transport: e.target.value as AddMcpFormValues['transport'],
              })
            }
          >
            <option value="sse">SSE (Server-Sent Events)</option>
            <option value="streamable_http">Streamable HTTP</option>
          </Select>
        </div>

        <div>
          <FieldLabel>Category</FieldLabel>
          <Select
            value={values.category}
            onChange={(e) => onChange({ category: e.target.value })}
          >
            <option value="trading">Trading &amp; Crypto</option>
            <option value="developer">Developer &amp; DevOps</option>
            <option value="database">Database &amp; Query</option>
            <option value="research">Research &amp; Science</option>
            <option value="general">General</option>
          </Select>
        </div>
      </div>

      <div className={styles.formGrid2}>
        <div>
          <FieldLabel>Auth Header (Optional)</FieldLabel>
          <Input
            type="password"
            mono
            placeholder="Bearer sk-..."
            value={values.authHeader}
            onChange={(e) => onChange({ authHeader: e.target.value })}
          />
        </div>

        <div>
          <FieldLabel>Visibility</FieldLabel>
          <div className={styles.radioRow}>
            <label className={styles.radioLabel}>
              <input
                type="radio"
                name="mcp-visibility"
                checked={!values.isPublic}
                onChange={() => onChange({ isPublic: false })}
              />
              <Lock size={12} /> Private
            </label>
            <label className={styles.radioLabel}>
              <input
                type="radio"
                name="mcp-visibility"
                checked={values.isPublic}
                onChange={() => onChange({ isPublic: true })}
              />
              <Globe size={12} /> Public
            </label>
          </div>
        </div>
      </div>

      <div>
        <FieldLabel>Description</FieldLabel>
        <Input
          type="text"
          placeholder="Short description of provided tools..."
          value={values.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>

      {verifyResult && (
        <AlertBanner
          variant={verifyResult.status === 'online' ? 'success' : 'error'}
          message={verifyResult.message}
        />
      )}

      <div className={styles.formActions}>
        <Button
          variant="secondary"
          onClick={onVerify}
          disabled={isVerifying}
        >
          <RefreshCw
            size={13}
            className={isVerifying ? 'animate-spin' : undefined}
          />
          <span>{isVerifying ? 'Testing...' : 'Test Connection'}</span>
        </Button>

        <Button type="submit" variant="primary">
          Save &amp; Register
        </Button>
      </div>
    </form>
  );
}

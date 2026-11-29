import { useState, useEffect, useCallback } from 'react';
import { mcpApi } from '../../api';
import type {
  CustomMcpServer,
  McpServerBase,
  McpVerifyResult,
} from '../../../shared';
import type { AddMcpFormValues } from './AddMcpFormTab';

export type McpHubTab = 'catalog' | 'private' | 'add';

const INITIAL_FORM: AddMcpFormValues = {
  name: '',
  label: '',
  url: '',
  transport: 'sse',
  authHeader: '',
  category: 'general',
  isPublic: false,
  description: '',
};

interface UseMcpHubOptions {
  isOpen: boolean;
  onSaveCustomMcp: (mcp: CustomMcpServer) => void;
}

export function useMcpHub({ isOpen, onSaveCustomMcp }: UseMcpHubOptions) {
  const [activeTab, setActiveTab] = useState<McpHubTab>('catalog');
  const [catalogList, setCatalogList] = useState<McpServerBase[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [formValues, setFormValues] = useState<AddMcpFormValues>(INITIAL_FORM);
  const [formError, setFormError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<McpVerifyResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    mcpApi
      .getMcpCatalog(controller.signal)
      .then((data) => {
        setCatalogList(data.catalog ?? data.servers ?? []);
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          console.warn('Catalog fetch failed:', err);
        }
      });
    return () => controller.abort();
  }, [isOpen]);

  const updateForm = useCallback((patch: Partial<AddMcpFormValues>) => {
    setFormValues((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleVerify = useCallback(async () => {
    setFormError('');
    if (!formValues.url.trim() || !formValues.name.trim()) {
      setFormError('Connector slug and endpoint URL are required.');
      return;
    }

    setIsVerifying(true);
    setVerifyResult(null);

    try {
      const headers = formValues.authHeader.trim()
        ? { Authorization: formValues.authHeader.trim() }
        : undefined;

      const res = await mcpApi.verifyMcpServer({
        name: formValues.name.trim().toLowerCase().replace(/\s+/g, '_'),
        label: formValues.label.trim() || formValues.name.trim(),
        url: formValues.url.trim(),
        transport: formValues.transport,
        headers,
        category: formValues.category,
        is_public: formValues.isPublic,
        description: formValues.description.trim(),
      });
      setVerifyResult(res);
    } catch (err) {
      setVerifyResult({
        status: 'error',
        message:
          err instanceof Error
            ? `Connection failed: ${err.message}`
            : 'Connection failed',
      });
    } finally {
      setIsVerifying(false);
    }
  }, [formValues]);

  const handleSave = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      setFormError('');
      if (!formValues.url.trim() || !formValues.name.trim()) {
        setFormError('Connector slug and endpoint URL are required.');
        return;
      }

      const headers = formValues.authHeader.trim()
        ? { Authorization: formValues.authHeader.trim() }
        : undefined;

      const newMcp: CustomMcpServer = {
        name: formValues.name.trim().toLowerCase().replace(/\s+/g, '_'),
        label: formValues.label.trim() || formValues.name.trim(),
        url: formValues.url.trim(),
        transport: formValues.transport,
        headers,
        category: formValues.category,
        is_public: formValues.isPublic,
        description: formValues.description.trim() || 'Custom MCP Connector',
        is_custom: true,
        tools_preview: verifyResult?.tools?.map((t) => t.name) || [],
      };

      onSaveCustomMcp(newMcp);
      setFormValues(INITIAL_FORM);
      setVerifyResult(null);
      setActiveTab('private');
    },
    [formValues, verifyResult, onSaveCustomMcp]
  );

  return {
    activeTab,
    setActiveTab,
    catalogList,
    searchFilter,
    setSearchFilter,
    categoryFilter,
    setCategoryFilter,
    formValues,
    formError,
    isVerifying,
    verifyResult,
    updateForm,
    handleVerify,
    handleSave,
  };
}

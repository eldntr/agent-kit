import { useState, useEffect, useCallback } from 'react';
import { authApi } from '../../api';
import type { ApiKeyItem, UserMemoryItem } from '../../../shared';

export function useAccessAndMemory(activeUserId: string) {
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [memories, setMemories] = useState<UserMemoryItem[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [newMemoryContent, setNewMemoryContent] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState('preference');

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setErrorMsg('');
    try {
      const [keysRes, memRes] = await Promise.all([
        authApi.listApiKeys(signal),
        authApi.listUserMemories(signal),
      ]);
      setKeys(keysRes.api_keys || []);
      setMemories(memRes.memories || []);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Failed to load API keys and user memories.'
        );
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [activeUserId, loadAll]);

  const handleCreateKey = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newKeyName.trim()) return;
      setErrorMsg('');
      try {
        const res = await authApi.createApiKey(newKeyName.trim());
        setCreatedRawKey(res.key);
        setNewKeyName('');
        await loadAll();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to create API key.'
        );
      }
    },
    [newKeyName, loadAll]
  );

  const handleRevokeKey = useCallback(async (keyId: string) => {
    setErrorMsg('');
    try {
      await authApi.revokeApiKey(keyId);
      setKeys((prev) => prev.filter((k) => k.id !== keyId));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to revoke API key.'
      );
    }
  }, []);

  const handleAddMemory = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newMemoryContent.trim()) return;
      setErrorMsg('');
      try {
        const res = await authApi.saveUserMemory({
          content: newMemoryContent.trim(),
          category: newMemoryCategory,
        });
        setMemories((prev) => [res.memory, ...prev]);
        setNewMemoryContent('');
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to save memory.'
        );
      }
    },
    [newMemoryContent, newMemoryCategory]
  );

  const handleDeleteMemory = useCallback(async (memoryId: string) => {
    setErrorMsg('');
    try {
      await authApi.deleteUserMemory(memoryId);
      setMemories((prev) => prev.filter((m) => m.id !== memoryId));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to delete memory.'
      );
    }
  }, []);

  const copyRawKey = useCallback(() => {
    if (!createdRawKey) return;
    navigator.clipboard.writeText(createdRawKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1800);
  }, [createdRawKey]);

  return {
    keys,
    memories,
    errorMsg,
    newKeyName,
    setNewKeyName,
    createdRawKey,
    copiedKey,
    newMemoryContent,
    setNewMemoryContent,
    newMemoryCategory,
    setNewMemoryCategory,
    handleCreateKey,
    handleRevokeKey,
    handleAddMemory,
    handleDeleteMemory,
    copyRawKey,
  };
}

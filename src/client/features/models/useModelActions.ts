import { useState, useCallback } from 'react';
import { modelsApi } from '../../api';
import type { ModelVerifyResult } from '../../../shared';

interface UseModelActionsOptions {
  onRefreshModels?: () => void;
}

export function useModelActions({ onRefreshModels }: UseModelActionsOptions = {}) {
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [verifyResult, setVerifyResult] = useState<ModelVerifyResult | null>(null);

  const clearVerifyResult = useCallback(() => {
    setVerifyResult(null);
  }, []);

  const verifyModel = useCallback(async (rawModelId: string) => {
    const cleanModel = rawModelId.trim();
    if (!cleanModel || /\s/.test(cleanModel)) {
      setVerifyResult({
        status: 'error',
        message: 'Enter a valid model ID without spaces to test.',
      });
      return null;
    }

    setIsVerifying(true);
    setVerifyResult(null);
    try {
      const res = await modelsApi.verifyModel({ model: cleanModel });
      setVerifyResult(res);
      return res;
    } catch (err) {
      const errorRes: ModelVerifyResult = {
        status: 'error',
        model: cleanModel,
        message:
          err instanceof Error ? err.message : 'Model verification failed.',
      };
      setVerifyResult(errorRes);
      return errorRes;
    } finally {
      setIsVerifying(false);
    }
  }, []);

  const saveModel = useCallback(
    async (rawModelId: string): Promise<string | null> => {
      const cleanModel = rawModelId.trim();
      if (!cleanModel || /\s/.test(cleanModel)) {
        setVerifyResult({
          status: 'error',
          message: 'Enter a valid model ID without spaces before saving.',
        });
        return null;
      }

      setIsSaving(true);
      try {
        const res = await modelsApi.saveModel({ model_id: cleanModel });
        onRefreshModels?.();
        setVerifyResult((prev) =>
          prev?.status === 'online'
            ? prev
            : {
                status: 'online',
                model: res.model.model_id,
                provider: res.model.provider,
                message: `Saved '${res.model.model_id}' to catalog.`,
              }
        );
        return res.model.model_id;
      } catch (err) {
        setVerifyResult({
          status: 'error',
          model: cleanModel,
          message:
            err instanceof Error ? err.message : 'Failed to save model.',
        });
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [onRefreshModels]
  );

  const deleteModel = useCallback(
    async (modelId: string) => {
      try {
        await modelsApi.deleteModel(modelId);
        onRefreshModels?.();
        return true;
      } catch (err) {
        setVerifyResult({
          status: 'error',
          model: modelId,
          message:
            err instanceof Error ? err.message : 'Failed to delete model.',
        });
        return false;
      }
    },
    [onRefreshModels]
  );

  return {
    isVerifying,
    isSaving,
    verifyResult,
    clearVerifyResult,
    verifyModel,
    saveModel,
    deleteModel,
  };
}

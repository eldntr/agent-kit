import { type NextRequest, NextResponse } from 'next/server';
import { getDefaultModelId } from '@/infra/llm-providers/langchain-model-factory';
import { resolveRequestAuth } from '@/server/http/auth';
import { ModelRepository, type SaveModelInput } from '@/infra/db/catalog-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, saveModelSchema } from '@/server/http/validation';

export async function GET(req: NextRequest) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const models = await ModelRepository.listModels(auth.userId);
    return NextResponse.json({
      models,
      default_model: getDefaultModelId(),
      total: models.length,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiHandler(req, async () => {
    const parsed = await parseJsonBody(req, saveModelSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data as SaveModelInput & { user_id?: string };
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    try {
      const saved = await ModelRepository.saveModel(body, auth.userId);
      return NextResponse.json({
        success: true,
        model: saved,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('Model ID')) {
        throw new AppError(400, 'INVALID_MODEL_ID', message);
      }
      throw err;
    }
  });
}

import { type NextRequest, NextResponse } from 'next/server';
import { getDefaultModelId } from '@/llm/client';
import { resolveRequestAuth } from '@/system/auth';
import { ModelRepository, type SaveModelInput } from '@/system/db/catalog-repo';
import { parseJsonBody, saveModelSchema } from '@/system/http/validation';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const models = await ModelRepository.listModels(auth.userId);
    return NextResponse.json({
      models,
      default_model: getDefaultModelId(),
      total: models.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to list available models';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody(req, saveModelSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data as SaveModelInput & { user_id?: string };
    const auth = await resolveRequestAuth(req, body.user_id);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const saved = await ModelRepository.saveModel(body, auth.userId);
    return NextResponse.json({
      success: true,
      model: saved,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to save custom model';
    const isValidation = message.includes('Model ID');
    return NextResponse.json({ error: message }, { status: isValidation ? 400 : 500 });
  }
}

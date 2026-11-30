import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { executeAutomationRun } from '@/server/use-cases/automations/run-automation';
import { AutomationRepository } from '@/infra/db/automation-repo';
import { withApiHandler } from '@/server/http/api-handler';
import { parseJsonBody, triggerAutomationSchema } from '@/server/http/validation';

export const maxDuration = 180;
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withApiHandler(req, async () => {
    const startTime = Date.now();
    try {
      const { id } = await params;
      const parsed = await parseJsonBody(req, triggerAutomationSchema);
      if (!parsed.ok) return parsed.response;

      const body = parsed.data;
      const auth = await resolveRequestAuth(req, body.user_id, 'automations:trigger');
      if (auth.error) {
        return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });
      }

      const auto = await AutomationRepository.getAutomation(id, auth.userId);
      if (!auto) {
        return NextResponse.json({ error: `Automation '${id}' tidak ditemukan` }, { status: 404 });
      }

      if (!auto.is_active) {
        return NextResponse.json(
          { error: `Automation '${auto.name}' sedang dinonaktifkan` },
          { status: 400 }
        );
      }

      const prompt =
        body.prompt ||
        body.message ||
        body.input ||
        body.alert ||
        body.text ||
        'Jalankan evaluasi dan analisis terkini sesuai instruksi otomasi.';

      const triggerSource = body.trigger_source === 'manual' ? 'manual' : 'webhook';

      const result = await executeAutomationRun({
        automation: auto,
        prompt: String(prompt),
        userId: auth.userId,
        triggerSource,
        body,
        signal: req.signal,
      });

      return NextResponse.json(result);
    } catch (err: any) {
      const isAbort =
        err?.name === 'AbortError' || /abort|cancel/i.test(String(err?.message || ''));
      return NextResponse.json(
        {
          error: err?.message || 'Automation execution failed',
          execution_time_ms: Date.now() - startTime,
        },
        { status: isAbort ? 499 : 500 }
      );
    }
  });
}

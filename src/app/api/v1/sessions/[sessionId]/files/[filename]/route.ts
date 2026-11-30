import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/server/http/auth';
import { ChatSessionRepository, SessionFilesRepository } from '@/infra/db/chat-repo';
import { AppError, withApiHandler } from '@/server/http/api-handler';

function getContentType(filename: string, fileType?: string): string {
  const ext = (filename.split('.').pop() || fileType || '').toLowerCase();
  switch (ext) {
    case 'csv':
      return 'text/csv; charset=utf-8';
    case 'json':
      return 'application/json; charset=utf-8';
    case 'txt':
    case 'md':
      return 'text/plain; charset=utf-8';
    case 'png':
      return 'image/png';
    default:
      return 'application/octet-stream';
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string; filename: string }> }
) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { sessionId, filename } = await context.params;
    if (!sessionId || !filename) {
      throw new AppError(400, 'BAD_REQUEST', 'Session ID and filename are required');
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      throw new AppError(404, 'NOT_FOUND', 'Session not found');
    }

    const decodedFilename = decodeURIComponent(filename);
    const file = await SessionFilesRepository.getFile(sessionId, decodedFilename, auth.userId);

    if (!file) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `File '${decodedFilename}' not found in session '${sessionId}'`
      );
    }

    const contentType = getContentType(file.filename, file.file_type);
    const isBinary = file.encoding === 'base64';
    const bodyBuf = isBinary
      ? Buffer.from(file.content, 'base64')
      : Buffer.from(file.content, 'utf8');
    const isInlineImage = contentType.startsWith('image/');

    return new NextResponse(new Uint8Array(bodyBuf), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `${
          isInlineImage ? 'inline' : 'attachment'
        }; filename="${encodeURIComponent(file.filename)}"`,
        'Content-Length': String(bodyBuf.byteLength),
        'Cache-Control': isInlineImage ? 'private, max-age=300' : 'no-cache',
      },
    });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string; filename: string }> }
) {
  return withApiHandler(req, async () => {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      throw new AppError(auth.status ?? 401, 'UNAUTHORIZED', auth.error);
    }

    const { sessionId, filename } = await context.params;
    if (!sessionId || !filename) {
      throw new AppError(400, 'BAD_REQUEST', 'Session ID and filename are required');
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      throw new AppError(404, 'NOT_FOUND', 'Session not found');
    }

    const decodedFilename = decodeURIComponent(filename);
    const deleted = await SessionFilesRepository.deleteFile(
      sessionId,
      decodedFilename,
      auth.userId
    );

    return NextResponse.json({
      success: deleted,
      session_id: sessionId,
      filename: decodedFilename,
    });
  });
}

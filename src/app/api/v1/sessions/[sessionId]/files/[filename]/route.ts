import { type NextRequest, NextResponse } from 'next/server';
import { resolveRequestAuth } from '@/system/auth';
import { ChatSessionRepository, SessionFilesRepository } from '@/system/db/chat-repo';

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
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { sessionId, filename } = await context.params;
    if (!sessionId || !filename) {
      return NextResponse.json({ error: 'Session ID and filename are required' }, { status: 400 });
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    const decodedFilename = decodeURIComponent(filename);
    const file = await SessionFilesRepository.getFile(sessionId, decodedFilename, auth.userId);

    if (!file) {
      return NextResponse.json(
        { error: `File '${decodedFilename}' not found in session '${sessionId}'` },
        { status: 404 }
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
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to download session file' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string; filename: string }> }
) {
  try {
    const auth = await resolveRequestAuth(req);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const { sessionId, filename } = await context.params;
    if (!sessionId || !filename) {
      return NextResponse.json({ error: 'Session ID and filename are required' }, { status: 400 });
    }

    const session = await ChatSessionRepository.getSession(sessionId);
    if (session && String(session.user_id || 'default') !== auth.userId) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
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
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to delete session file' },
      { status: 500 }
    );
  }
}

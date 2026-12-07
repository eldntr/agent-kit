import { sanitizeFilename } from '../../shared';
import type { ArtifactServicePort } from '../ports';
import type { ChatAttachmentInput } from '../types';

const DEFAULT_MAX_PREVIEW_CHARS = 3500;

export interface PrepareTurnAttachmentsParams {
  attachments?: ChatAttachmentInput[];
  sessionId?: string;
  userId: string;
  artifactsPort: ArtifactServicePort;
  maxPreviewChars?: number;
  onWarning?: (message: string, error?: unknown) => void;
}

export interface PreparedTurnAttachments {
  imageDataUrls: string[];
  attachmentContextNote: string;
}

/**
 * Processes user-uploaded attachments for a chat turn: separates image data URLs for multimodal
 * LLM input, persists text files to session storage & sandbox (`data/<filename>`), and builds
 * a bounded context note for the prompt.
 */
export async function prepareTurnAttachments(
  params: PrepareTurnAttachmentsParams
): Promise<PreparedTurnAttachments> {
  const list = Array.isArray(params.attachments) ? params.attachments : [];
  if (list.length === 0) {
    return { imageDataUrls: [], attachmentContextNote: '' };
  }

  const maxPreviewChars = Math.max(100, params.maxPreviewChars ?? DEFAULT_MAX_PREVIEW_CHARS);
  const imageDataUrls: string[] = [];
  const fileNotes: string[] = [];

  for (const att of list) {
    const rawName = (att.name || 'attachment').trim();
    const mime = (att.mime_type || '').toLowerCase();

    if (typeof att.data_url === 'string' && att.data_url.startsWith('data:image/')) {
      imageDataUrls.push(att.data_url);
      fileNotes.push(`- Image attachment: "${rawName}" (attached directly in user message)`);
      continue;
    }

    if (typeof att.text_content === 'string') {
      const safeName = sanitizeFilename(rawName) || 'attachment.txt';
      const content = att.text_content;
      if (params.sessionId) {
        try {
          await params.artifactsPort.publishSessionArtifact({
            sessionId: params.sessionId,
            userId: params.userId,
            filename: safeName,
            content,
            summary: `User uploaded attachment (${mime || 'text'})`,
            syncToSandbox: true,
          });
        } catch (err) {
          params.onWarning?.(`Failed to publish user attachment "${safeName}"`, err);
        }
      }
      const preview = content.slice(0, maxPreviewChars);
      const truncatedNote =
        content.length > maxPreviewChars
          ? `\n... [truncated ${content.length - maxPreviewChars} chars; full file is available at sandbox data/${safeName}]`
          : '';
      fileNotes.push(
        `- Uploaded file: "${safeName}" (available in sandbox at data/${safeName})\n\`\`\`\n${preview}${truncatedNote}\n\`\`\``
      );
    }
  }

  return {
    imageDataUrls,
    attachmentContextNote: fileNotes.join('\n\n'),
  };
}

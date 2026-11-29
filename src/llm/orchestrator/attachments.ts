import { SessionFilesRepository } from '../../system/db/chat-repo';
import { syncFileToSandbox } from '../../system/sandbox/runner';
import type { ChatAttachmentInput } from '../types';

export async function prepareTurnAttachments(params: {
  attachments?: ChatAttachmentInput[];
  sessionId?: string;
  userId: string;
}): Promise<{
  imageDataUrls: string[];
  attachmentContextNote: string;
}> {
  const list = Array.isArray(params.attachments) ? params.attachments : [];
  if (list.length === 0) {
    return { imageDataUrls: [], attachmentContextNote: '' };
  }

  const imageDataUrls: string[] = [];
  const fileNotes: string[] = [];

  for (const att of list) {
    const name = (att.name || 'attachment').trim();
    const mime = (att.mime_type || '').toLowerCase();

    if (
      typeof att.data_url === 'string' &&
      att.data_url.startsWith('data:image/')
    ) {
      imageDataUrls.push(att.data_url);
      fileNotes.push(
        `- Image attachment: "${name}" (attached directly in user message)`
      );
      continue;
    }

    if (typeof att.text_content === 'string') {
      const content = att.text_content;
      if (params.sessionId) {
        await SessionFilesRepository.saveFile({
          sessionId: params.sessionId,
          userId: params.userId,
          filename: name,
          content,
          summary: `User uploaded attachment (${mime || 'text'})`,
        }).catch(() => {});
        await syncFileToSandbox(
          params.sessionId,
          name,
          content,
          params.userId,
          'data'
        ).catch(() => {});
      }
      const preview = content.slice(0, 3500);
      const truncatedNote =
        content.length > 3500
          ? `\n... [truncated ${content.length - 3500} chars; full file is available at sandbox data/${name}]`
          : '';
      fileNotes.push(
        `- Uploaded file: "${name}" (available in sandbox at data/${name})\n\`\`\`\n${preview}${truncatedNote}\n\`\`\``
      );
    }
  }

  return {
    imageDataUrls,
    attachmentContextNote:
      fileNotes.length > 0
        ? `[USER ATTACHMENTS]\n${fileNotes.join('\n\n')}`
        : '',
  };
}

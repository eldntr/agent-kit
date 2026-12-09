import { useState, useCallback } from 'react';
import type { ChatAttachment } from '../../../shared';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_BYTES = 256 * 1024;
const MAX_ATTACHMENTS = 6;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image attachment'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read text attachment'));
    reader.readAsText(file);
  });
}

export function useChatAttachments() {
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [attachError, setAttachError] = useState('');

  const handleFilesSelected = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setAttachError('');
    const nextItems: ChatAttachment[] = [];

    for (const file of files) {
      try {
        if (file.type.startsWith('image/')) {
          if (file.size > MAX_IMAGE_BYTES) {
            setAttachError(`${file.name} exceeds 4MB image limit.`);
            continue;
          }
          const dataUrl = await readFileAsDataUrl(file);
          nextItems.push({
            name: file.name,
            mime_type: file.type || 'image/png',
            data_url: dataUrl,
          });
        } else {
          if (file.size > MAX_TEXT_BYTES) {
            setAttachError(`${file.name} exceeds 256KB text limit.`);
            continue;
          }
          const textContent = await readFileAsText(file);
          nextItems.push({
            name: file.name,
            mime_type: file.type || 'text/plain',
            text_content: textContent,
          });
        }
      } catch {
        setAttachError(`Could not read ${file.name}.`);
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems].slice(0, MAX_ATTACHMENTS));
    }
  }, []);

  const removeAttachment = useCallback((index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const consumeAttachments = useCallback((): ChatAttachment[] | undefined => {
    if (attachments.length === 0) return undefined;
    const toSend = [...attachments];
    setAttachments([]);
    setAttachError('');
    return toSend;
  }, [attachments]);

  const restoreAttachments = useCallback((items?: ChatAttachment[]) => {
    if (items?.length) setAttachments(items);
  }, []);

  return {
    attachments,
    attachError,
    handleFilesSelected,
    removeAttachment,
    consumeAttachments,
    restoreAttachments,
  };
}

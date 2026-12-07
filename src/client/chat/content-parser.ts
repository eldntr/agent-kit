import { extractChartUrls, type ArtifactRef, type AttachedFile } from '../../shared';

export type ContentSegment =
  | { type: 'text'; content: string }
  | { type: 'json_card'; data: unknown; raw: string };

export function stabilizeStreamingMarkdown(markdown: string): string {
  if (!markdown) return markdown;
  const lines = markdown.split('\n');
  let fenceCount = 0;
  for (const line of lines) {
    if (/^[ \t]{0,3}```/.test(line)) {
      fenceCount += 1;
    }
  }
  if (fenceCount % 2 === 1) {
    return markdown.endsWith('\n') ? `${markdown}\`\`\`` : `${markdown}\n\`\`\``;
  }

  const lastLine = lines[lines.length - 1] ?? '';
  let inlineBackticks = 0;
  for (let i = 0; i < lastLine.length; i++) {
    if (lastLine[i] === '`' && lastLine[i - 1] !== '\\') {
      inlineBackticks += 1;
    }
  }
  if (inlineBackticks % 2 === 1) {
    return `${markdown}\``;
  }

  const boldMarkers = lastLine.match(/\*\*/g)?.length ?? 0;
  if (boldMarkers % 2 === 1) {
    return `${markdown}**`;
  }

  return markdown;
}

export function splitThinkBlocks(raw: string): { thought: string; answer: string } {
  if (!raw) return { thought: '', answer: '' };
  const thoughts: string[] = [];
  let answer = raw.replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner: string) => {
    if (inner.trim()) thoughts.push(inner.trim());
    return '';
  });
  const unclosedIdx = answer.toLowerCase().indexOf('<think>');
  if (unclosedIdx !== -1) {
    thoughts.push(answer.slice(unclosedIdx + 7).trim());
    answer = answer.slice(0, unclosedIdx);
  }
  return { thought: thoughts.join('\n\n'), answer: answer.trimStart() };
}

export function parseContentSegments(text: string): ContentSegment[] {
  if (!text) return [];
  const segments: ContentSegment[] = [];
  const codeBlockRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
  let lastIndex = 0;

  for (const match of text.matchAll(codeBlockRegex)) {
    const rawBlock = match[0];
    const body = (match[1] || '').trim();
    const matchIndex = match.index ?? 0;

    if (matchIndex > lastIndex) {
      const pre = text.slice(lastIndex, matchIndex);
      if (pre.trim()) segments.push({ type: 'text', content: pre });
    }

    let parsedJson: unknown = null;
    if (
      (body.startsWith('{') && body.endsWith('}')) ||
      (body.startsWith('[') && body.endsWith(']'))
    ) {
      try {
        const candidate: unknown = JSON.parse(body);
        if (typeof candidate === 'object' && candidate !== null) parsedJson = candidate;
      } catch {
        parsedJson = null;
      }
    }

    segments.push(
      parsedJson !== null
        ? { type: 'json_card', data: parsedJson, raw: body }
        : { type: 'text', content: rawBlock }
    );
    lastIndex = matchIndex + rawBlock.length;
  }

  if (lastIndex > 0) {
    const rem = text.slice(lastIndex);
    if (rem.trim()) segments.push({ type: 'text', content: rem });
    return segments;
  }

  const rawJsonMatch = text.match(/(?:^|\n)\s*(?:json\s*)?([{[][\s\S]*?[}\]])\s*$/i);
  if (rawJsonMatch && rawJsonMatch.index !== undefined) {
    const candidate = rawJsonMatch[1].trim();
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (typeof parsed === 'object' && parsed !== null) {
        const preText = text.slice(0, rawJsonMatch.index).trim();
        if (preText) segments.push({ type: 'text', content: preText });
        segments.push({ type: 'json_card', data: parsed, raw: candidate });
        return segments;
      }
    } catch {
      // fall through to plain text
    }
  }

  return [{ type: 'text', content: text }];
}

export function extractChartsFromMessage(params: {
  artifacts?: ArtifactRef[];
  toolOutputs?: unknown[];
}): string[] {
  const urls = new Set<string>();
  for (const ref of params.artifacts || []) {
    if (ref.kind === 'chart' && ref.url) urls.add(ref.url);
  }
  for (const out of params.toolOutputs || []) {
    const raw = typeof out === 'string' ? out : JSON.stringify(out || '');
    for (const url of extractChartUrls(raw)) urls.add(url);
  }
  return Array.from(urls);
}

export function extractFilesFromMessage(params: {
  content?: string;
  artifacts?: ArtifactRef[];
  toolOutputs?: unknown[];
}): AttachedFile[] {
  const files = new Map<string, AttachedFile>();
  const resolveType = (name: string): AttachedFile['type'] =>
    name.endsWith('.csv') ? 'csv' : name.endsWith('.json') ? 'json' : 'text';

  for (const ref of params.artifacts || []) {
    if (ref.kind === 'file' && ref.name && ref.url && !ref.name.toLowerCase().endsWith('.png')) {
      files.set(ref.name, { name: ref.name, url: ref.url, type: resolveType(ref.name) });
    }
  }

  const scan = (text: unknown) => {
    if (typeof text !== 'string') return;
    for (const m of text.matchAll(/\[FILE_SAVED:\s*([^|\]]+?)\s*\|\s*([^\]]+?)\]/gi)) {
      const name = m[1].trim();
      if (!name.toLowerCase().endsWith('.png')) {
        files.set(name, { name, url: m[2].trim(), type: resolveType(name) });
      }
    }
    for (const m of text.matchAll(
      /(\/api\/v1\/sessions\/[a-zA-Z0-9_%-]+\/files\/([a-zA-Z0-9_\-.]+)(?:\?[^\s)"'`\]]+)?)/gi
    )) {
      const name = m[2];
      if (!name.toLowerCase().endsWith('.png') && !files.has(name)) {
        files.set(name, { name, url: m[1], type: resolveType(name) });
      }
    }
  };

  scan(params.content);
  for (const out of params.toolOutputs || []) {
    scan(typeof out === 'string' ? out : JSON.stringify(out || ''));
  }
  return Array.from(files.values());
}

import type { AttachedFile, ChatMessage, MessageBlock } from '../../../shared';

export type ContentSegment =
  | { type: 'text'; content: string }
  | { type: 'json_card'; data: unknown; raw: string };

export function parseContentSegments(text: string): ContentSegment[] {
  if (!text) return [];
  const segments: ContentSegment[] = [];

  const codeBlockRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
  let hasCodeBlock = false;
  let lastIndex = 0;

  for (const match of text.matchAll(codeBlockRegex)) {
    hasCodeBlock = true;
    const rawBlock = match[0];
    const body = (match[1] || '').trim();
    const matchIndex = match.index ?? 0;

    if (matchIndex > lastIndex) {
      const textPart = text.slice(lastIndex, matchIndex);
      if (textPart.trim()) {
        segments.push({ type: 'text', content: textPart });
      }
    }

    let isJson = false;
    if (
      (body.startsWith('{') && body.endsWith('}')) ||
      (body.startsWith('[') && body.endsWith(']'))
    ) {
      try {
        const parsed: unknown = JSON.parse(body);
        if (typeof parsed === 'object' && parsed !== null) {
          isJson = true;
          segments.push({
            type: 'json_card',
            data: parsed,
            raw: body,
          });
        }
      } catch {
        isJson = false;
      }
    }

    if (!isJson) {
      segments.push({ type: 'text', content: rawBlock });
    }

    lastIndex = matchIndex + rawBlock.length;
  }

  if (hasCodeBlock) {
    if (lastIndex < text.length) {
      const remaining = text.slice(lastIndex);
      if (remaining.trim()) {
        segments.push({ type: 'text', content: remaining });
      }
    }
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
      // fallback to plain text
    }
  }

  segments.push({ type: 'text', content: text });
  return segments;
}

export function extractChartsFromMessage(message: ChatMessage | null | undefined): string[] {
  if (!message) return [];
  const chartUrls = new Set<string>();

  if (Array.isArray(message.artifacts)) {
    for (const ref of message.artifacts) {
      if (ref.kind === 'chart' && ref.url) {
        chartUrls.add(ref.url);
      }
    }
  }

  const regex =
    /(?:\/api\/v1\/sessions\/[a-zA-Z0-9_%-]+\/files\/[a-zA-Z0-9_\-.]+\.png(?:\?[^\s)"'`\]]+)?|\/charts\/(?:[a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_\-.]+\.png)/gi;

  const collectFromOutput = (output: unknown) => {
    const raw = typeof output === 'string' ? output : JSON.stringify(output || '');
    const matches = raw.match(regex);
    if (matches) {
      for (const url of matches) {
        chartUrls.add(url);
      }
    }
  };

  if (Array.isArray(message.blocks)) {
    for (const b of message.blocks) {
      if (b.type === 'reasoning_step' && Array.isArray(b.tools)) {
        for (const t of b.tools) {
          collectFromOutput(t.output);
        }
      } else if (b.type === 'tool' && b.output) {
        collectFromOutput(b.output);
      }
    }
  }

  if (Array.isArray(message.tools)) {
    for (const t of message.tools) {
      collectFromOutput(t.output);
    }
  }

  return Array.from(chartUrls);
}

export function extractFilesFromMessage(message: ChatMessage | null | undefined): AttachedFile[] {
  if (!message) return [];
  const files = new Map<string, AttachedFile>();

  const resolveType = (name: string): AttachedFile['type'] =>
    name.endsWith('.csv') ? 'csv' : name.endsWith('.json') ? 'json' : 'text';

  if (Array.isArray(message.artifacts)) {
    for (const ref of message.artifacts) {
      if (ref.kind === 'file' && ref.name && ref.url && !ref.name.toLowerCase().endsWith('.png')) {
        files.set(ref.name, { name: ref.name, url: ref.url, type: resolveType(ref.name) });
      }
    }
  }

  const scan = (text: unknown) => {
    if (typeof text !== 'string') return;

    const savedRegex = /\[FILE_SAVED:\s*([^|\]]+?)\s*\|\s*([^\]]+?)\]/gi;
    for (const match of text.matchAll(savedRegex)) {
      const name = match[1].trim();
      const url = match[2].trim();
      if (name.toLowerCase().endsWith('.png')) continue;
      files.set(name, { name, url, type: resolveType(name) });
    }

    const urlRegex =
      /(\/api\/v1\/sessions\/[a-zA-Z0-9_%-]+\/files\/([a-zA-Z0-9_\-.]+)(?:\?[^\s)"'`\]]+)?)/gi;
    for (const match of text.matchAll(urlRegex)) {
      const url = match[1];
      const name = match[2];
      if (name.toLowerCase().endsWith('.png')) continue;
      if (!files.has(name)) {
        files.set(name, { name, url, type: resolveType(name) });
      }
    }
  };

  scan(message.content);

  if (Array.isArray(message.tools)) {
    for (const t of message.tools) {
      const raw = typeof t.output === 'string' ? t.output : JSON.stringify(t.output || '');
      scan(raw);
    }
  }

  return Array.from(files.values());
}

export function smoothTrailingText(content: string, hasCharts: boolean): string {
  if (!content || !hasCharts) return content;
  return content.replace(
    /(?:in|at|like|namely|as follows|berikut)\s*$/i,
    (match) => `${match} this time range is visualized in the chart below:`
  );
}

export function normalizeMessageBlocks(message: ChatMessage): MessageBlock[] {
  const hasBlocks = Array.isArray(message.blocks) && message.blocks.length > 0;
  const hasTodos = Boolean(message.todos && message.todos.length > 0);
  const hasTools = Boolean(message.tools && message.tools.length > 0);
  const hasAnswer = Boolean(message.content && message.content.trim());

  if (hasBlocks && message.blocks) {
    const blocks = [...message.blocks];
    if (hasTodos && !blocks.some((b) => b.type === 'todo')) {
      blocks.push({ type: 'todo' });
    }
    return blocks;
  }

  const fallbackBlocks: MessageBlock[] = [];
  if (hasTodos) {
    fallbackBlocks.push({ type: 'todo' });
  }
  if (hasTools && message.tools) {
    fallbackBlocks.push({
      type: 'reasoning_step',
      id: 'legacy-tools',
      thought: message.thought || '',
      tools: message.tools,
      status: message.isStreaming ? 'running' : 'done',
    });
  }
  if (hasAnswer) {
    fallbackBlocks.push({ type: 'text', content: message.content });
  }
  return fallbackBlocks;
}

export interface ChartPlacementPlan {
  segmentsByBlockIndex: Map<number, ContentSegment[]>;
  beforeSegmentCharts: Map<string, string[]>;
  afterBlockCharts: Map<number, string[]>;
  trailingCharts: string[];
}

export function buildChartPlacementPlan(
  blocks: MessageBlock[],
  standaloneCharts: string[]
): ChartPlacementPlan {
  const segmentsByBlockIndex = new Map<number, ContentSegment[]>();
  const beforeSegmentCharts = new Map<string, string[]>();
  const afterBlockCharts = new Map<number, string[]>();

  let nextChartIndex = 0;
  const consumeRemainingCharts = (): string[] => {
    if (nextChartIndex >= standaloneCharts.length) return [];
    const batch = standaloneCharts.slice(nextChartIndex);
    nextChartIndex = standaloneCharts.length;
    return batch;
  };

  blocks.forEach((block, blockIdx) => {
    if (block.type !== 'text' || !block.content.trim()) return;
    const segments = parseContentSegments(block.content);
    segmentsByBlockIndex.set(blockIdx, segments);

    const hasJsonCard = segments.some((s) => s.type === 'json_card');
    segments.forEach((seg, segIdx) => {
      if (seg.type === 'json_card') {
        const pending = consumeRemainingCharts();
        if (pending.length > 0) {
          beforeSegmentCharts.set(`${blockIdx}:${segIdx}`, pending);
        }
      }
    });

    if (!hasJsonCard) {
      const pending = consumeRemainingCharts();
      if (pending.length > 0) {
        afterBlockCharts.set(blockIdx, pending);
      }
    }
  });

  return {
    segmentsByBlockIndex,
    beforeSegmentCharts,
    afterBlockCharts,
    trailingCharts: consumeRemainingCharts(),
  };
}

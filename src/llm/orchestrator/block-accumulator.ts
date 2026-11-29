import type { AgentBlock, ReasoningStepBlock, ToolTrace, TextBlock } from '../types';

export class BlockAccumulator {
  public readonly collectedThoughts: string[] = [];
  public readonly collectedTraces: ToolTrace[] = [];
  public readonly collectedAnswer: string[] = [];
  public readonly collectedBlocks: AgentBlock[] = [];
  public collectedTodos: any[] = [];

  public appendThought(thoughtChunk: string): void {
    const cleaned = thoughtChunk.replace(/<\/?think>/gi, '');
    if (!cleaned) return;

    this.collectedThoughts.push(cleaned);

    const last = this.collectedBlocks[this.collectedBlocks.length - 1];
    if (last && last.type === 'reasoning_step') {
      const step = last as ReasoningStepBlock;
      step.thought = (step.thought || '') + cleaned;
      step.status = 'running';
    } else {
      const step: ReasoningStepBlock = {
        type: 'reasoning_step',
        id: `rstep-${Date.now()}-${this.collectedBlocks.length}`,
        thought: cleaned,
        tools: [],
        status: 'running',
      };
      this.collectedBlocks.push(step);
    }
  }

  public appendToolAction(traceObj: ToolTrace): void {
    this.collectedTraces.push(traceObj);

    const last = this.collectedBlocks[this.collectedBlocks.length - 1];
    if (last && last.type === 'reasoning_step') {
      const step = last as ReasoningStepBlock;
      step.tools.push({ ...traceObj });
      step.status = 'running';
    } else {
      const step: ReasoningStepBlock = {
        type: 'reasoning_step',
        id: `rstep-${Date.now()}-${this.collectedBlocks.length}`,
        thought: '',
        tools: [{ ...traceObj }],
        status: 'running',
      };
      this.collectedBlocks.push(step);
    }

    if (traceObj.tool === 'manage_todos' && !this.collectedBlocks.some((b) => b.type === 'todo')) {
      this.collectedBlocks.push({ type: 'todo' });
    }
  }

  public updateToolObservation(toolId: string, output: any, isLastInBatch = true): void {
    for (let i = this.collectedTraces.length - 1; i >= 0; i--) {
      if (this.collectedTraces[i].id === toolId) {
        this.collectedTraces[i].output = output;
        this.collectedTraces[i].status = 'done';
        break;
      }
    }

    for (let i = this.collectedBlocks.length - 1; i >= 0; i--) {
      const block = this.collectedBlocks[i];
      if (block.type === 'reasoning_step') {
        const step = block as ReasoningStepBlock;
        const tools = step.tools || [];
        for (let j = tools.length - 1; j >= 0; j--) {
          if (tools[j].id === toolId || tools[j].status === 'running') {
            tools[j].output = output;
            tools[j].status = 'done';
            const allDone = tools.every((t) => t.status === 'done');
            if (allDone && isLastInBatch) {
              step.status = 'done';
            }
            return;
          }
        }
      }
    }
  }

  public appendTextBlock(deltaText: string): void {
    const cleaned = deltaText.replace(/<\/?think>/gi, '');
    if (!cleaned) return;

    const last = this.collectedBlocks[this.collectedBlocks.length - 1];
    if (last && last.type === 'text') {
      (last as TextBlock).content += cleaned;
      this.collectedAnswer.push(cleaned);
      return;
    }

    // Ignore leading pure whitespace after </think> to avoid separating thought from tool actions
    if (!cleaned.trim()) return;

    this.markRunningStepsDone();
    this.collectedAnswer.push(cleaned);
    this.collectedBlocks.push({
      type: 'text',
      content: cleaned.replace(/^\s+/, ''),
    });
  }

  public markRunningStepsDone(): void {
    for (const b of this.collectedBlocks) {
      if (b.type === 'reasoning_step') {
        const step = b as ReasoningStepBlock;
        if (step.status === 'running') {
          step.status = 'done';
        }
      }
    }
  }

  public fallbackThoughtToAnswer(): string {
    const fallback = this.collectedThoughts.join('');
    this.collectedThoughts.length = 0;
    this.collectedBlocks.length = 0;
    this.appendTextBlock(fallback);
    return fallback;
  }

  public getFullAnswer(): string {
    return this.collectedAnswer.join('').trim();
  }
}

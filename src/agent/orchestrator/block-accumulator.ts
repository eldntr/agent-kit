import {
  appendTextDeltaToBlocks,
  appendThoughtToBlocks,
  appendToolActionToBlocks,
  applyToolObservationToBlocks,
  markRunningStepsDoneInBlocks,
  type ArtifactRef,
  type MessageBlock,
} from '../../shared';
import type { AgentBlock, ToolTrace } from '../types';

export class BlockAccumulator {
  public readonly collectedThoughts: string[] = [];
  public readonly collectedTraces: ToolTrace[] = [];
  public readonly collectedAnswer: string[] = [];
  public collectedBlocks: AgentBlock[] = [];
  public collectedTodos: any[] = [];
  public collectedArtifacts: ArtifactRef[] = [];

  public addArtifacts(refs?: ArtifactRef[]): void {
    if (!Array.isArray(refs) || refs.length === 0) return;
    const seen = new Set(this.collectedArtifacts.map((a) => `${a.kind}:${a.url}`));
    for (const ref of refs) {
      const key = `${ref.kind}:${ref.url}`;
      if (!seen.has(key)) {
        seen.add(key);
        this.collectedArtifacts.push(ref);
      }
    }
  }

  public appendThought(thoughtChunk: string): void {
    const { blocks, cleaned } = appendThoughtToBlocks(
      this.collectedBlocks as MessageBlock[],
      thoughtChunk
    );
    if (!cleaned) return;
    this.collectedThoughts.push(cleaned);
    this.collectedBlocks = blocks;
  }

  public appendToolAction(traceObj: ToolTrace): void {
    this.collectedTraces.push(traceObj);
    this.collectedBlocks = appendToolActionToBlocks(this.collectedBlocks as MessageBlock[], {
      id: traceObj.id,
      tool: traceObj.tool,
      input: traceObj.input,
      output: traceObj.output,
      status: traceObj.status === 'running' ? 'running' : 'done',
    });
  }

  public updateToolObservation(toolId: string, output: any, isLastInBatch = true): void {
    for (let i = this.collectedTraces.length - 1; i >= 0; i--) {
      if (this.collectedTraces[i].id === toolId) {
        this.collectedTraces[i].output = output;
        this.collectedTraces[i].status = 'done';
        break;
      }
    }

    this.collectedBlocks = applyToolObservationToBlocks(
      this.collectedBlocks as MessageBlock[],
      toolId,
      output,
      isLastInBatch
    );
  }

  public appendTextBlock(deltaText: string): void {
    const { blocks, appendedText } = appendTextDeltaToBlocks(
      this.collectedBlocks as MessageBlock[],
      deltaText
    );
    if (!appendedText) return;
    this.collectedAnswer.push(appendedText);
    this.collectedBlocks = blocks;
  }

  public markRunningStepsDone(): void {
    this.collectedBlocks = markRunningStepsDoneInBlocks(this.collectedBlocks as MessageBlock[]);
  }

  public fallbackThoughtToAnswer(): string {
    const fallback = this.collectedThoughts.join('');
    this.collectedThoughts.length = 0;
    this.collectedBlocks = [];
    this.appendTextBlock(fallback);
    return fallback;
  }

  public getFullAnswer(): string {
    return this.collectedAnswer.join('').trim();
  }
}

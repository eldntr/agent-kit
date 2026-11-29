/**
 * Stream tag parser for extracting <think>...</think> reasoning tags
 * that might be split across incoming delta chunks.
 */

export interface ParsedStreamChunk {
  thoughts: string[];
  answers: string[];
}

export class StreamTagParser {
  private inThinkingTag = false;
  private buffer = '';

  private getTrailingTagPrefixLen(buf: string, targetTag: string): number {
    const maxLen = Math.min(buf.length, targetTag.length - 1);
    for (let len = maxLen; len >= 1; len--) {
      if (
        buf.slice(-len).toLowerCase() ===
        targetTag.slice(0, len).toLowerCase()
      ) {
        return len;
      }
    }
    return 0;
  }

  public feed(
    rawContent: string,
    routeAllToThought = false
  ): ParsedStreamChunk {
    const result: ParsedStreamChunk = { thoughts: [], answers: [] };
    if (!rawContent) return result;

    this.buffer += rawContent;

    while (this.buffer.length > 0) {
      if (!this.inThinkingTag) {
        const openIdx = this.buffer.toLowerCase().indexOf('<think>');
        if (openIdx !== -1) {
          const before = this.buffer.slice(0, openIdx);
          if (before) {
            if (routeAllToThought) {
              result.thoughts.push(before);
            } else {
              result.answers.push(before);
            }
          }
          this.inThinkingTag = true;
          this.buffer = this.buffer.slice(openIdx + 7);
          continue;
        }

        const holdLen = this.getTrailingTagPrefixLen(this.buffer, '<think>');
        const emitPart = holdLen > 0 ? this.buffer.slice(0, -holdLen) : this.buffer;
        this.buffer = holdLen > 0 ? this.buffer.slice(-holdLen) : '';
        if (emitPart) {
          if (routeAllToThought) {
            result.thoughts.push(emitPart);
          } else {
            result.answers.push(emitPart);
          }
        }
        break;
      } else {
        const closeIdx = this.buffer.toLowerCase().indexOf('</think>');
        if (closeIdx !== -1) {
          const before = this.buffer.slice(0, closeIdx);
          if (before) {
            result.thoughts.push(before);
          }
          this.inThinkingTag = false;
          this.buffer = this.buffer.slice(closeIdx + 8);
          continue;
        }

        const holdLen = this.getTrailingTagPrefixLen(this.buffer, '</think>');
        const emitPart = holdLen > 0 ? this.buffer.slice(0, -holdLen) : this.buffer;
        this.buffer = holdLen > 0 ? this.buffer.slice(-holdLen) : '';
        if (emitPart) {
          result.thoughts.push(emitPart);
        }
        break;
      }
    }

    return result;
  }

  public flush(routeAllToThought = false): ParsedStreamChunk {
    const result: ParsedStreamChunk = { thoughts: [], answers: [] };
    if (!this.buffer) return result;

    const leftover = this.buffer.replace(/<\/?think>/gi, '');
    this.buffer = '';
    if (leftover) {
      if (this.inThinkingTag || routeAllToThought) {
        result.thoughts.push(leftover);
      } else {
        result.answers.push(leftover);
      }
    }
    return result;
  }

  public isInThinking(): boolean {
    return this.inThinkingTag;
  }
}


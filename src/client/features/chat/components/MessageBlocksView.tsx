import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { MessageBlock, TodoItem } from '../../../../shared';
import type { ChartPlacementPlan } from '../content-parser';
import { smoothTrailingText } from '../content-parser';
import { ReasoningStepCard } from './ExecutionCards';
import { ChartDisplayCard, TodoListCard } from './MessagePrimitives';
import UniversalJsonCard from './UniversalJsonCard';
import styles from './chat.module.css';

interface HastNodeLike {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: unknown[];
}

function isChartImageSrc(src: unknown): src is string {
  return (
    typeof src === 'string' &&
    src.length > 0 &&
    (src.startsWith('/charts/') || src.includes('chart'))
  );
}

function containsChartImage(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  const el = node as HastNodeLike;
  if (
    el.type === 'element' &&
    el.tagName === 'img' &&
    isChartImageSrc(el.properties?.src)
  ) {
    return true;
  }
  if (Array.isArray(el.children)) {
    return el.children.some(containsChartImage);
  }
  return false;
}

function MarkdownSegment({ content }: { content: string }) {
  return (
    <div className="agent-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ node, children, ...props }) => {
            if (containsChartImage(node)) {
              return <div className="agent-prose-block">{children}</div>;
            }
            return <p {...props}>{children}</p>;
          },
          a: ({ href, children, ...props }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              {...props}
            >
              {children}
            </a>
          ),
          table: ({ children, ...props }) => (
            <div className="agent-table-wrap">
              <table {...props}>{children}</table>
            </div>
          ),
          img: ({ src, alt }) => {
            if (typeof src !== 'string' || !src) return null;
            if (isChartImageSrc(src)) {
              return (
                <ChartDisplayCard
                  chartUrl={src}
                  title={alt || 'Quantitative Chart'}
                />
              );
            }
            return <img src={src} alt={alt || ''} />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

interface MessageBlocksViewProps {
  blocks: MessageBlock[];
  todos: TodoItem[];
  isStreaming: boolean;
  hasStandaloneCharts: boolean;
  placementPlan: ChartPlacementPlan;
}

export default function MessageBlocksView({
  blocks,
  todos,
  isStreaming,
  hasStandaloneCharts,
  placementPlan,
}: MessageBlocksViewProps) {
  const hasTodos = todos.length > 0;

  return (
    <div className={styles.blocksStack}>
      {blocks.map((block, idx) => {
        if (block.type === 'reasoning_step') {
          const stepRunning =
            isStreaming &&
            (block.status === 'running' ||
              (Array.isArray(block.tools) &&
                block.tools.some((t) => t.status === 'running')));
          return (
            <ReasoningStepCard
              key={block.id || `rstep-${idx}`}
              title={block.title}
              thought={block.thought}
              tools={block.tools || []}
              isRunning={stepRunning}
            />
          );
        }

        if (block.type === 'text' && block.content && block.content.trim()) {
          const segments = placementPlan.segmentsByBlockIndex.get(idx) || [];
          const afterCharts = placementPlan.afterBlockCharts.get(idx) || [];

          return (
            <div key={`text-${idx}`} className={styles.textBlockWrap}>
              {segments.map((seg, sIdx) => {
                if (seg.type === 'json_card') {
                  const beforeCharts =
                    placementPlan.beforeSegmentCharts.get(`${idx}:${sIdx}`) || [];
                  return (
                    <React.Fragment key={`json-wrap-${idx}-${sIdx}`}>
                      {beforeCharts.map((chartUrl) => (
                        <ChartDisplayCard key={chartUrl} chartUrl={chartUrl} />
                      ))}
                      <UniversalJsonCard data={seg.data} rawJson={seg.raw} />
                    </React.Fragment>
                  );
                }

                return (
                  <MarkdownSegment
                    key={`subtext-${idx}-${sIdx}`}
                    content={smoothTrailingText(seg.content, hasStandaloneCharts)}
                  />
                );
              })}

              {afterCharts.map((chartUrl) => (
                <ChartDisplayCard key={chartUrl} chartUrl={chartUrl} />
              ))}
            </div>
          );
        }

        if (block.type === 'todo' && hasTodos) {
          return <TodoListCard key={`todo-${idx}`} todos={todos} />;
        }

        if (block.type === 'tool') {
          return (
            <ReasoningStepCard
              key={block.id || `tool-${idx}`}
              tools={[
                {
                  id: block.id,
                  tool: block.tool,
                  input: block.input,
                  output: block.output,
                  status: block.status || 'done',
                },
              ]}
              isRunning={block.status === 'running' && isStreaming}
            />
          );
        }

        return null;
      })}
    </div>
  );
}

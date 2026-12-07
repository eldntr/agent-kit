'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import MessageList from '../chat/components/ChatMessage';
import ChatInput from '../chat/input/ChatInput';
import Sidebar from './Sidebar';
import TopNav from './TopNav';
import WelcomeScreen from './WelcomeScreen';
import { useWorkspace, WorkspaceProvider } from './WorkspaceContext';
import WorkspaceModals from './WorkspaceModals';

function WorkspaceContent() {
  const ws = useWorkspace();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 80;
    isNearBottomRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom);
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  }, [ws.activeSessionId]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !isNearBottomRef.current) return;
    if (ws.isLoading) {
      el.scrollTop = el.scrollHeight;
    } else {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [ws.messages, ws.turnMeta.statusText, ws.streamError, ws.isLoading]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#09090b] text-zinc-100">
      {ws.isMobile && ws.isSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs"
          onClick={() => ws.setMobileDrawerOpen(false)}
        />
      )}

      <Sidebar />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopNav />

        {ws.messages.length === 0 ? (
          <WelcomeScreen />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="relative flex min-h-0 flex-1 flex-col">
              <div
                ref={scrollContainerRef}
                onScroll={handleScroll}
                className="flex-1 overflow-y-auto px-3 py-5 sm:px-6"
              >
                <div className="mx-auto w-full max-w-[780px]">
                  <MessageList
                    messages={ws.messages}
                    getToolCalls={ws.getToolCallsForMessage}
                    interrupts={ws.interrupts}
                    turnMeta={ws.turnMeta}
                    attachmentsByMsgId={ws.attachmentsByMsgId}
                    streamError={ws.streamError}
                    canRetry={ws.canRetry}
                    isStreaming={ws.isLoading}
                    onRegeneratePrompt={ws.handleSend}
                    onRetry={ws.handleRetry}
                    onResolveApproval={ws.handleResolveApproval}
                  />
                </div>
              </div>

              {showScrollToBottom && (
                <button
                  type="button"
                  onClick={scrollToBottom}
                  aria-label="Scroll to bottom"
                  className="absolute bottom-4 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/95 px-3 py-1.5 text-xs font-medium text-zinc-200 shadow-lg backdrop-blur-xs transition-colors hover:border-zinc-500 hover:bg-zinc-800 cursor-pointer"
                >
                  <ArrowDown size={13} />
                  <span>Scroll to bottom</span>
                </button>
              )}
            </div>

            <div className="border-t border-zinc-900 bg-[#09090b]/95 px-3 py-3 sm:px-6">
              <ChatInput
                onSend={ws.handleSend}
                onStop={ws.abortStream}
                isLoading={ws.isLoading}
                hasPendingApproval={ws.hasPendingApproval}
                availableSkills={ws.availableSkills}
                onOpenSkills={() => ws.openModal('skills')}
                onOpenMCP={() => ws.openModal('mcp')}
                selectedModel={ws.activeChatModel}
                availableModels={ws.availableModels}
                onSelectModel={ws.handleSelectChatModel}
                onRefreshModels={() => ws.refreshModelsList()}
              />
            </div>
          </div>
        )}
      </main>

      <WorkspaceModals />
    </div>
  );
}

export default function WorkspaceShell({ initialThreadId }: { initialThreadId?: string } = {}) {
  return (
    <WorkspaceProvider initialThreadId={initialThreadId}>
      <WorkspaceContent />
    </WorkspaceProvider>
  );
}

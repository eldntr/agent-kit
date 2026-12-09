import React from 'react';
import { Sparkles } from 'lucide-react';
import { useAppBranding } from './AppBrandingContext';
import ChatInput from '../chat/input/ChatInput';
import { AgentLogo } from '../ui';
import { useWorkspace } from './WorkspaceContext';

export default function WelcomeScreen() {
  const branding = useAppBranding();
  const ws = useWorkspace();
  const prompts = branding.suggestedPrompts.slice(0, 4);

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto px-4 py-8">
      <div className="w-full max-w-[780px] space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center gap-2.5">
            <AgentLogo size={24} />
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100">
              <span>{branding.name.toUpperCase()}</span>
              <span className="text-zinc-600">/</span>
              <span className="font-mono text-sm font-semibold text-emerald-400">
                {branding.badge}
              </span>
            </h1>
          </div>
          <p className="text-xs text-zinc-400">{branding.subtitle}</p>
        </div>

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

        {prompts.length > 0 && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {prompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={ws.isLoading || ws.hasPendingApproval}
                onClick={() => {
                  void ws.handleSend(prompt);
                }}
                className="group flex items-start gap-2.5 rounded-xl border border-zinc-800/80 bg-[#111114]/80 px-3.5 py-2.5 text-left text-xs leading-relaxed text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles
                  size={13}
                  className="mt-0.5 shrink-0 text-zinc-500 transition-colors group-hover:text-emerald-400"
                />
                <span>{prompt}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

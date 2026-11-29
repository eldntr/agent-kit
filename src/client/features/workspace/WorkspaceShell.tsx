'use client';

import React from 'react';
import Sidebar from '../sidebar/Sidebar';
import ChatMessage from '../chat/components/ChatMessage';
import ChatInput from '../chat/input/ChatInput';
import TopNav from './TopNav';
import WelcomeScreen from './WelcomeScreen';
import WorkspaceModals from './WorkspaceModals';
import { useWorkspaceShell } from './hooks/useWorkspaceShell';
import styles from './workspace.module.css';

export default function WorkspaceShell() {
  const ws = useWorkspaceShell();

  return (
    <div className={styles.shell}>
      {ws.isMobile && ws.isSidebarOpen && (
        <div
          className={styles.sidebarBackdrop}
          onClick={() => ws.setMobileDrawerOpen(false)}
        />
      )}

      <Sidebar
        isOpen={ws.isSidebarOpen}
        isMobile={ws.isMobile}
        onToggle={ws.toggleSidebar}
        sessions={ws.sessions}
        activeSessionId={ws.activeSessionId}
        onSelectSession={ws.handleSelectSessionSafe}
        onNewSession={ws.handleNewSessionSafe}
        onDeleteSession={ws.handleDeleteSessionSafe}
        onOpenSettings={() => {
          ws.openModal('settings');
          ws.closeSidebarOnMobile();
        }}
        onOpenMCP={() => {
          ws.openModal('mcp');
          ws.closeSidebarOnMobile();
        }}
        onOpenSkills={() => {
          ws.openModal('skills');
          ws.closeSidebarOnMobile();
        }}
        onOpenAutomations={() => {
          ws.openModal('automations');
          ws.closeSidebarOnMobile();
        }}
        activeSkillsCount={ws.activeSkillNames.length}
        automationsCount={ws.automationsCount}
        activeUserId={ws.activeUserId}
        currentUser={ws.currentUser}
        onOpenLogin={() => {
          ws.openAuthModal('login');
          ws.closeSidebarOnMobile();
        }}
        onOpenRegister={() => {
          ws.openAuthModal('register');
          ws.closeSidebarOnMobile();
        }}
        onLogout={ws.handleLogoutSafe}
      />

      <main className={styles.main}>
        <TopNav
          isMobile={ws.isMobile}
          onToggleSidebar={ws.toggleSidebar}
          onNewChat={ws.handleNewSessionSafe}
          activeTitle={ws.activeSessionTitle}
        />

        {ws.messages.length === 0 ? (
          <WelcomeScreen
            input={ws.input}
            setInput={ws.setInput}
            onSend={ws.handleSend}
            onStop={ws.abortStream}
            isLoading={ws.isLoading}
            availableSkills={ws.availableSkills}
            onOpenSkills={() => ws.openModal('skills')}
            onOpenMCP={() => ws.openModal('mcp')}
            selectedModel={ws.activeChatModel}
            availableModels={ws.availableModels}
            onSelectModel={ws.handleSelectChatModel}
            onRefreshModels={ws.refreshModelsList}
          />
        ) : (
          <div className={styles.chatContainer}>
            <div className={styles.chatScroll}>
              <div className={styles.chatColumn}>
                {ws.messages.map((msg, idx) => {
                  const prompt =
                    msg.role === 'assistant'
                      ? ws.findPrecedingUserPrompt(ws.messages, idx)
                      : undefined;
                  return (
                    <ChatMessage
                      key={msg.id}
                      message={msg}
                      onRegenerate={
                        prompt ? () => ws.handleSend(prompt) : undefined
                      }
                    />
                  );
                })}
                <div ref={ws.messagesEndRef} />
              </div>
            </div>

            <div className={styles.inputDock}>
              <ChatInput
                input={ws.input}
                setInput={ws.setInput}
                onSend={ws.handleSend}
                onStop={ws.abortStream}
                isLoading={ws.isLoading}
                availableSkills={ws.availableSkills}
                onOpenSkills={() => ws.openModal('skills')}
                onOpenMCP={() => ws.openModal('mcp')}
                selectedModel={ws.activeChatModel}
                availableModels={ws.availableModels}
                onSelectModel={ws.handleSelectChatModel}
                onRefreshModels={ws.refreshModelsList}
              />
            </div>
          </div>
        )}
      </main>

      <WorkspaceModals
        modal={ws.modal}
        activeUserId={ws.activeUserId}
        mcpData={ws.mcpData}
        availableModels={ws.availableModels}
        defaultModel={ws.defaultChatModel}
        customMcps={ws.customMcps}
        activeMcpNames={ws.activeMcpNames}
        activeSkillNames={ws.activeSkillNames}
        userSettings={ws.userSettings}
        onClose={ws.closeModal}
        onOpenMcpModal={() => ws.openModal('mcp')}
        onToggleMcpActive={ws.toggleMcpActive}
        onSaveCustomMcp={ws.saveCustomMcp}
        onDeleteCustomMcp={ws.deleteCustomMcp}
        onToggleSkillActive={ws.toggleSkillActive}
        onSaveSettings={ws.setUserSettings}
        onAuthSuccess={ws.handleAuthSuccess}
        onSelectSession={ws.handleSelectSessionSafe}
        onRefreshSkills={() => ws.refreshSkillsList()}
        onRefreshModels={() => ws.refreshModelsList()}
        onRefreshAutomationsCount={() => ws.refreshAutomationsCount()}
        onRefreshSessions={() => ws.fetchDbSessions()}
      />
    </div>
  );
}

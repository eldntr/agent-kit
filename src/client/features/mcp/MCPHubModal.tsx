import React from 'react';
import { Cpu, Lock, Plus } from 'lucide-react';
import type { CustomMcpServer, McpServerBase } from '../../../shared';
import { Modal, Tabs, type TabOption } from '../../ui';
import AddMcpFormTab from './AddMcpFormTab';
import McpCatalogTab from './McpCatalogTab';
import PrivateMcpListTab from './PrivateMcpListTab';
import { type McpHubTab, useMcpHub } from './useMcpHub';

interface MCPHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  customMcps: CustomMcpServer[];
  onSaveCustomMcp: (mcp: CustomMcpServer) => void;
  onDeleteCustomMcp: (name: string) => void;
  onToggleMcpActive: (mcp: McpServerBase) => void;
  activeMcpNames?: string[];
}

export default function MCPHubModal({
  isOpen,
  onClose,
  customMcps,
  onSaveCustomMcp,
  onDeleteCustomMcp,
  onToggleMcpActive,
  activeMcpNames = [],
}: MCPHubModalProps) {
  const hub = useMcpHub({ isOpen, onSaveCustomMcp });

  const tabs: ReadonlyArray<TabOption<McpHubTab>> = [
    { id: 'catalog', label: `Catalog (${hub.catalogList.length})` },
    {
      id: 'private',
      label: `Private (${customMcps.length})`,
      icon: <Lock size={12} />,
    },
    {
      id: 'add',
      label: 'Add New',
      icon: <Plus size={13} />,
    },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="MCP Hub & Custom Connectors"
      subtitle="Attach public catalog servers or register private MCP endpoints"
      icon={<Cpu size={16} />}
      size="lg"
      subHeader={
        <Tabs
          items={tabs}
          activeId={hub.activeTab}
          onChange={hub.setActiveTab}
        />
      }
    >
      {hub.activeTab === 'catalog' && (
        <McpCatalogTab
          catalog={hub.catalogList}
          activeMcpNames={activeMcpNames}
          searchFilter={hub.searchFilter}
          categoryFilter={hub.categoryFilter}
          onSearchChange={hub.setSearchFilter}
          onCategoryChange={hub.setCategoryFilter}
          onToggleActive={onToggleMcpActive}
        />
      )}

      {hub.activeTab === 'private' && (
        <PrivateMcpListTab
          customMcps={customMcps}
          activeMcpNames={activeMcpNames}
          onToggleActive={onToggleMcpActive}
          onDelete={onDeleteCustomMcp}
          onAddNew={() => hub.setActiveTab('add')}
        />
      )}

      {hub.activeTab === 'add' && (
        <AddMcpFormTab
          values={hub.formValues}
          isVerifying={hub.isVerifying}
          verifyResult={hub.verifyResult}
          formError={hub.formError}
          onChange={hub.updateForm}
          onVerify={hub.handleVerify}
          onSave={hub.handleSave}
        />
      )}
    </Modal>
  );
}

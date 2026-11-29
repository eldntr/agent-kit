import React from 'react';
import styles from './ui.module.css';

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
}

export interface TabsProps<T extends string> {
  items: ReadonlyArray<TabOption<T>>;
  activeId: T;
  onChange: (id: T) => void;
  rightSlot?: React.ReactNode;
}

export function Tabs<T extends string>({
  items,
  activeId,
  onChange,
  rightSlot,
}: TabsProps<T>) {
  return (
    <div className={styles.tabBar}>
      <div className={styles.tabList} role="tablist">
        {items.map((tab) => {
          const isActive = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={`${styles.tabItem} ${isActive ? styles.tabItemActive : ''}`.trim()}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
      {rightSlot && <div className={styles.tabRightSlot}>{rightSlot}</div>}
    </div>
  );
}

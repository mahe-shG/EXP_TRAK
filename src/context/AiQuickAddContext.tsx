import { createContext, useContext, type ReactNode } from 'react';

export interface AiQuickAddContextValue {
  openAiQuickAdd: () => void;
  /** Increments every time the shared AI Quick Add overlay saves an entry. */
  savedTick: number;
}

const AiQuickAddContext = createContext<AiQuickAddContextValue | null>(null);

export interface AiQuickAddProviderProps {
  openAiQuickAdd: () => void;
  savedTick: number;
  children: ReactNode;
}

/**
 * Lets tab screens (like Home's command bar) trigger the single shared
 * in-tree AI Quick Add overlay hosted outside `BlurTargetView`.
 */
export function AiQuickAddProvider({
  openAiQuickAdd,
  savedTick,
  children,
}: AiQuickAddProviderProps) {
  return (
    <AiQuickAddContext.Provider value={{ openAiQuickAdd, savedTick }}>
      {children}
    </AiQuickAddContext.Provider>
  );
}

export function useAiQuickAdd(): AiQuickAddContextValue | null {
  return useContext(AiQuickAddContext);
}

import {
  createContext,
  useContext,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import type { View } from 'react-native';

export type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

export interface BlurTargetContextValue {
  targetRef: BlurTargetRef;
  /** True only after `BlurTargetView` has mounted and completed layout (valid native handle). */
  isReady: boolean;
}

const BlurTargetContext = createContext<BlurTargetContextValue | null>(null);

export interface BlurTargetProviderProps {
  targetRef: BlurTargetRef;
  isReady: boolean;
  children: ReactNode;
}

/**
 * Shares a dedicated sibling `BlurTargetView` ref wrapping ONLY `<AmbientBackdrop />`
 * so no `BlurView` inside screens, the floating tab bar, or inline overlays can ever
 * be a descendant of its own blur target on Android.
 */
export function BlurTargetProvider({
  targetRef,
  isReady,
  children,
}: BlurTargetProviderProps) {
  return (
    <BlurTargetContext.Provider value={{ targetRef, isReady }}>
      {children}
    </BlurTargetContext.Provider>
  );
}

export function useBlurTarget(): BlurTargetContextValue | null {
  return useContext(BlurTargetContext);
}

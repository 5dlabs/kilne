import * as Expo from "expo";
// oxlint-disable-next-line eslint/no-restricted-imports -- namespace access avoids Vitest strict-mock errors when tests mock react-native without TurboModuleRegistry
import * as ReactNative from "react-native";

function getRequireOptionalNativeModule(): ((name: string) => unknown) | null {
  try {
    const fn = (Expo as { readonly requireOptionalNativeModule?: unknown })
      .requireOptionalNativeModule;
    return typeof fn === "function" ? (fn as (name: string) => unknown) : null;
  } catch {
    return null;
  }
}

function getRequireNativeView(): unknown {
  try {
    return (Expo as { readonly requireNativeView?: unknown }).requireNativeView;
  } catch {
    return null;
  }
}

function getTurboModuleGetter(): ((name: string) => unknown) | null {
  try {
    const registry = (ReactNative as { readonly TurboModuleRegistry?: { readonly get?: unknown } })
      .TurboModuleRegistry;
    return typeof registry?.get === "function"
      ? (name: string) => (registry.get as (moduleName: string) => unknown)(name)
      : null;
  } catch {
    return null;
  }
}

export function hasExpoNativeModule(name: string): boolean {
  const requireOptional = getRequireOptionalNativeModule();
  if (!requireOptional) return false;
  try {
    return requireOptional(name) !== null;
  } catch {
    return false;
  }
}

/**
 * Checks whether an Expo module's native view is linked in the running binary.
 * In unit tests that mock only `expo.requireNativeView`, falls back to allowing
 * the mocked view constructor.
 */
export function hasExpoNativeView(moduleName: string): boolean {
  const requireOptional = getRequireOptionalNativeModule();
  if (requireOptional) {
    try {
      return requireOptional(moduleName) !== null;
    } catch {
      return false;
    }
  }
  return typeof getRequireNativeView() === "function";
}

export function hasTurboModule(
  name: string,
  options?: { readonly fallbackWhenUnshimmed?: boolean },
): boolean {
  const getTurboModule = getTurboModuleGetter();
  if (!getTurboModule) {
    return options?.fallbackWhenUnshimmed ?? false;
  }
  try {
    return getTurboModule(name) != null;
  } catch {
    return false;
  }
}

/**
 * True when running inside Expo Go (`ExpoGo` native module is only compiled into Expo Go).
 * Custom dev/preview/production binaries always return false.
 */
export function isExpoGoRuntime(): boolean {
  return hasExpoNativeModule("ExpoGo");
}

/**
 * T3 custom builds ship the react-native-screens v5 fork (`Stack.Host`, `Tabs.Host`,
 * `Split.Host`, `FormSheet`, `ScrollViewMarker`). Stock Expo Go only includes standard
 * `RNSScreenStack` / `RNSScreen`, so Expo Go uses the standard native-stack and Modal paths.
 */
export function hasV5ScreensSupport(): boolean {
  return !isExpoGoRuntime();
}

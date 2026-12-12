import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";
import type { Observe as ObserveApi } from "expo-observe";

/**
 * `expo-observe` eagerly requires both `ExpoAppMetrics` and `ExpoObserve` at import time.
 * Older dev clients built before those native modules were linked throw at boot if we import it
 * statically, so check for both native modules first before loading `expo-observe`.
 */
function loadObserve(): typeof ObserveApi | null {
  if (typeof requireOptionalNativeModule !== "function") return null;
  if (
    requireOptionalNativeModule("ExpoAppMetrics") === null ||
    requireOptionalNativeModule("ExpoObserve") === null
  ) {
    return null;
  }
  try {
    // Importing expo-observe installs its global JS error handler; reports leave only through the relay.
    return (require("expo-observe") as { readonly Observe?: typeof ObserveApi }).Observe ?? null;
  } catch {
    return null;
  }
}

const Observe = loadObserve();
const relayUrl: unknown = Constants.expoConfig?.extra?.relay?.url;
const appVariant: unknown = Constants.expoConfig?.extra?.appVariant;

export const crashReportingAvailable =
  Observe !== null && typeof relayUrl === "string" && relayUrl.trim() !== "";

export function reportObservedError(error: unknown): void {
  Observe?.reportError(error);
}

interface PromiseRejectionTracker {
  readonly enablePromiseRejectionTracker?: (options: {
    readonly allRejections: boolean;
    readonly onUnhandled: (id: number, rejection: unknown) => void;
  }) => void;
}

// React Native tracks unhandled rejections only in development, for LogBox; Observe has no hook.
if (Observe !== null && (typeof __DEV__ === "undefined" || !__DEV__)) {
  const hermes: PromiseRejectionTracker | undefined = Reflect.get(globalThis, "HermesInternal");
  hermes?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_id, rejection) => Observe.reportError(rejection),
  });
}

let latestConfiguration = 0;

// While sending is off, a dispatch pass drops what it finds, so one runs before turning it back on.
// Best effort: Observe skips the pass while it is backing off from a failed send.
export async function setCrashReportsEnabled(enabled: boolean) {
  if (Observe === null) return;
  const configuration = ++latestConfiguration;
  const dispatchingEnabled = crashReportingAvailable && enabled;
  if (dispatchingEnabled) {
    await Observe.dispatchEvents();
    if (configuration !== latestConfiguration) return;
  }
  Observe.configure({
    dispatchingEnabled,
    ...(typeof appVariant === "string" ? { environment: appVariant } : {}),
  });
}

if (Observe !== null) {
  if (!crashReportingAvailable) {
    void setCrashReportsEnabled(false);
  } else {
    // Observe keeps its last configuration across launches; configuring it off while the setting
    // loads would drop the last session's native crash. Imported lazily so the persistence graph
    // never runs ahead of the imports `index.ts` orders first.
    const changedSinceLoad = () => latestConfiguration !== 0;
    void import("../../persistence/imperative")
      .then(({ loadPreferences }) => loadPreferences())
      .then(
        (preferences) =>
          changedSinceLoad()
            ? undefined
            : setCrashReportsEnabled(preferences.crashReportsEnabled !== false),
        // Observe keeps the last choice it was given, which stands in for the unreadable one.
        (error: unknown) =>
          console.warn("[observe] could not read the crash report setting", error),
      )
      .catch((error: unknown) => {
        console.warn("[observe] could not apply the crash report setting", error);
      });
  }
}

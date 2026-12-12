import { useEffect, useState, type ComponentProps } from "react";
import {
  Keyboard,
  KeyboardAvoidingView as RNKeyboardAvoidingView,
  Platform,
  View,
  type ViewProps,
} from "react-native";
import * as NativeKeyboardController from "react-native-keyboard-controller";

import { hasTurboModule } from "./optionalNative";

type KeyboardControllerExports = typeof NativeKeyboardController;
type KeyboardEventName = Parameters<KeyboardControllerExports["KeyboardEvents"]["addListener"]>[0];
type KeyboardEventHandler = Parameters<
  KeyboardControllerExports["KeyboardEvents"]["addListener"]
>[1];

interface FallbackKeyboardState {
  readonly isVisible: boolean;
  readonly height: number;
  readonly duration: number;
  readonly timestamp: number;
  readonly target: number;
  readonly type: string;
  readonly appearance: string;
}

// `react-native-keyboard-controller` uses a lazy native Proxy at import time, so a static ESM
// import is safe in Expo Go as long as we never mount its native views or call native methods
// when the `KeyboardController` TurboModule is absent.
export const HAS_KEYBOARD_CONTROLLER = hasTurboModule("KeyboardController", {
  fallbackWhenUnshimmed: true,
});

const FALLBACK_KEYBOARD_STATE: FallbackKeyboardState = {
  isVisible: false,
  height: 0,
  duration: 0,
  timestamp: 0,
  target: -1,
  type: "default",
  appearance: "light",
};

function FallbackKeyboardProvider(
  props: ComponentProps<KeyboardControllerExports["KeyboardProvider"]>,
) {
  return <>{props.children}</>;
}

function FallbackKeyboardAvoidingView(
  props: ComponentProps<KeyboardControllerExports["KeyboardAvoidingView"]>,
) {
  const { automaticOffset: _automaticOffset, behavior, keyboardVerticalOffset, ...rest } = props;
  const rnBehavior =
    behavior === "height" || behavior === "padding" || behavior === "position"
      ? behavior
      : Platform.OS === "ios"
        ? "padding"
        : undefined;
  return (
    <RNKeyboardAvoidingView
      {...(rest as ViewProps)}
      behavior={rnBehavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
    />
  );
}

function FallbackKeyboardStickyView(
  props: ComponentProps<KeyboardControllerExports["KeyboardStickyView"]>,
) {
  const { offset: _offset, enabled: _enabled, ...rest } = props;
  return <View {...(rest as ViewProps)} />;
}

const FallbackKeyboardController = {
  isVisible: () => false,
  dismiss: async () => {
    Keyboard.dismiss();
  },
  preload: () => {},
  setInputMode: () => {},
  setDefaultMode: () => {},
  setFocusTo: () => {},
  state: () => FALLBACK_KEYBOARD_STATE,
} as unknown as KeyboardControllerExports["KeyboardController"];

const FallbackKeyboardEvents = {
  addListener: (name: KeyboardEventName, callback: KeyboardEventHandler) => {
    const sub = Keyboard.addListener(name, (event) => {
      callback({
        height: event.endCoordinates?.height ?? 0,
        duration: event.duration ?? 0,
        timestamp: Date.now(),
        target: -1,
        type: "default",
        appearance: "light",
      });
    });
    return { remove: () => sub.remove() };
  },
} as unknown as KeyboardControllerExports["KeyboardEvents"];

function fallbackUseKeyboardState<T = FallbackKeyboardState>(
  selector?: (state: FallbackKeyboardState) => T,
): T {
  const [state, setState] = useState<FallbackKeyboardState>(FALLBACK_KEYBOARD_STATE);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to React Native Keyboard events when keyboard-controller is unavailable
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (event) => {
      setState({
        ...FALLBACK_KEYBOARD_STATE,
        isVisible: true,
        height: event.endCoordinates?.height ?? 0,
        duration: event.duration ?? 0,
        timestamp: Date.now(),
      });
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      setState(FALLBACK_KEYBOARD_STATE);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (selector ? selector(state) : state) as T;
}

export const KeyboardProvider: KeyboardControllerExports["KeyboardProvider"] =
  HAS_KEYBOARD_CONTROLLER
    ? NativeKeyboardController.KeyboardProvider
    : (FallbackKeyboardProvider as unknown as KeyboardControllerExports["KeyboardProvider"]);

export const KeyboardAvoidingView: KeyboardControllerExports["KeyboardAvoidingView"] =
  HAS_KEYBOARD_CONTROLLER
    ? NativeKeyboardController.KeyboardAvoidingView
    : (FallbackKeyboardAvoidingView as unknown as KeyboardControllerExports["KeyboardAvoidingView"]);

export const KeyboardStickyView: KeyboardControllerExports["KeyboardStickyView"] =
  HAS_KEYBOARD_CONTROLLER
    ? NativeKeyboardController.KeyboardStickyView
    : (FallbackKeyboardStickyView as unknown as KeyboardControllerExports["KeyboardStickyView"]);

export const KeyboardController: KeyboardControllerExports["KeyboardController"] =
  HAS_KEYBOARD_CONTROLLER
    ? NativeKeyboardController.KeyboardController
    : FallbackKeyboardController;

export const KeyboardEvents: KeyboardControllerExports["KeyboardEvents"] = HAS_KEYBOARD_CONTROLLER
  ? NativeKeyboardController.KeyboardEvents
  : FallbackKeyboardEvents;

export const useKeyboardState: KeyboardControllerExports["useKeyboardState"] =
  HAS_KEYBOARD_CONTROLLER
    ? NativeKeyboardController.useKeyboardState
    : (fallbackUseKeyboardState as unknown as KeyboardControllerExports["useKeyboardState"]);

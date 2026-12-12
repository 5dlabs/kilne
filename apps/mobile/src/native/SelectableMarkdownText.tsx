import { Platform, Text } from "react-native";
import type { SelectableMarkdownTextProps } from "./SelectableMarkdownText.types";

import { themeColorWithAlpha } from "../lib/mobileTheme";
import { useUniwindTheme } from "../lib/useUniwindTheme";
import { hasTurboModule, isExpoGoRuntime } from "./optionalNative";

export type {
  MarkdownFileContextMenu,
  MarkdownFileContextMenuAction,
  MarkdownImageRenderer,
  MarkdownImageRequest,
  MarkdownImageSourceResolver,
  MarkdownLinkCustomization,
  NativeMarkdownTextStyle,
  SelectableMarkdownSkill,
} from "./SelectableMarkdownText.types";

type EnrichedMarkdownComponent = typeof import("./EnrichedMarkdownText").MobileEnrichedMarkdownText;

const NativeEnrichedMarkdownText: EnrichedMarkdownComponent | null = (() => {
  if (
    isExpoGoRuntime() ||
    !hasTurboModule("EnrichedMarkdownParser", { fallbackWhenUnshimmed: true })
  ) {
    return null;
  }
  try {
    const mod = require("./EnrichedMarkdownText") as typeof import("./EnrichedMarkdownText");
    return mod.MobileEnrichedMarkdownText ?? null;
  } catch {
    return null;
  }
})();

export function SelectableMarkdownText(props: SelectableMarkdownTextProps) {
  const theme = useUniwindTheme();
  const selectionColor = themeColorWithAlpha(theme["--color-focus"], 0.32);
  const selectionHandleColor = theme["--color-focus"];
  const textStyle =
    Platform.OS === "android"
      ? { selectionColor, selectionHandleColor, ...props.textStyle }
      : props.textStyle;

  if (!NativeEnrichedMarkdownText) {
    return (
      <Text
        selectable
        style={{
          color: textStyle.color,
          fontSize: textStyle.fontSize,
          lineHeight: textStyle.lineHeight,
          fontFamily: textStyle.fontFamily,
          marginTop: props.marginTop,
          marginBottom: props.marginBottom,
          writingDirection: props.writingDirection,
          textAlign: props.textAlign,
        }}
      >
        {props.markdown}
      </Text>
    );
  }

  return <NativeEnrichedMarkdownText {...props} textStyle={textStyle} />;
}

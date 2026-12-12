import { T, useGT } from "gt-react-native";
import { useId, useState } from "react";
import { Modal, Platform, Pressable, View } from "react-native";
import { FormSheet, ScreenStack } from "react-native-screens";
import { useResolveClassNames } from "uniwind";

import { AppText as Text } from "./AppText";
import { hasV5ScreensSupport } from "../../native/optionalNative";
import { nativeHeaderScrollEdgeEffects } from "../../native/StackHeader";
import { formSheetDetents } from "../../native/sheet-surface";
import { NativeHeader, NativeScreen } from "../../native/ThemedScreenStack";
import { SheetOpenContext } from "./SheetOpenContext";

const HEADER_SCROLL_EDGE_EFFECTS = nativeHeaderScrollEdgeEffects(Platform.OS, Platform.Version);

export type { SheetProps } from "./Sheet.types";
import type { SheetProps } from "./Sheet.types";

/** Native presentation. Scrollable children use automatic insets beneath the iOS header. */
export function Sheet(props: SheetProps) {
  const gt = useGT();
  const containerStyle = useResolveClassNames("bg-sheet");
  const screenId = useId();
  const [isOpen, setIsOpen] = useState(true);
  const close = () => {
    if (!props.dismissDisabled) setIsOpen(false);
  };

  if (!hasV5ScreensSupport()) {
    return (
      <Modal
        visible={isOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          if (!props.dismissDisabled) {
            setIsOpen(false);
            props.onClose();
          }
        }}
      >
        <View className="flex-1 bg-sheet">
          <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
            <Text className="text-base font-bold text-foreground">{props.title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Close ${{ title: props.title }}`}
              disabled={props.dismissDisabled}
              onPress={() => {
                if (!props.dismissDisabled) {
                  setIsOpen(false);
                  props.onClose();
                }
              }}
              className="rounded-full bg-surface-muted px-3 py-1.5"
            >
              <Text className="text-sm font-medium text-foreground">
                <T>Close</T>
              </Text>
            </Pressable>
          </View>
          <View className="flex-1">{props.children}</View>
        </View>
      </Modal>
    );
  }

  return (
    <FormSheet
      isOpen={isOpen}
      detents={formSheetDetents(0.5, 0.9)}
      prefersGrabberVisible
      preventNativeDismiss={props.dismissDisabled}
      // The header holds the close button, so the Duo needs no rail inside this sheet.
      prefersHorizontalBars
      nativeContainerStyle={containerStyle}
      onDismiss={props.onClose}
      onNativeDismiss={props.onClose}
    >
      {/* Flex children are not bounded by the FormSheet host, so pin to its edges. */}
      <View collapsable={false} className="absolute inset-0 bg-sheet">
        <ScreenStack style={{ flex: 1 }}>
          <NativeScreen
            activityState={2}
            enabled
            isNativeStack
            screenId={`app-sheet-${screenId}`}
            scrollEdgeEffects={HEADER_SCROLL_EDGE_EFFECTS}
            className="flex-1 bg-sheet"
          >
            <SheetOpenContext value={isOpen}>{props.children}</SheetOpenContext>
            <NativeHeader
              backgroundColor="rgba(0,0,0,0)"
              tintColorClassName="accent-foreground"
              hideBackButton
              hideShadow={false}
              title={props.title}
              titleColorClassName="accent-foreground"
              titleFontSize={18}
              titleFontWeight="800"
              translucent
              headerRightBarButtonItems={[
                {
                  type: "button",
                  icon: { name: "xmark", type: "sfSymbol" },
                  accessibilityLabel: gt`Close ${{ title: props.title }}`,
                  identifier: `app-sheet-close-${screenId}`,
                  disabled: props.dismissDisabled,
                  onPress: close,
                },
              ]}
            />
          </NativeScreen>
        </ScreenStack>
      </View>
    </FormSheet>
  );
}

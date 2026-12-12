import { useAuth } from "@clerk/expo";
import type {
  AuthView as AuthViewType,
  UserProfileCustomPage,
  UserProfileView as UserProfileViewType,
} from "@clerk/expo/native-components";
import { useNavigation } from "@react-navigation/native";
import { T, useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { isExpoGoRuntime } from "../../native/optionalNative";
import { hasCloudPublicConfig } from "../cloud/publicConfig";
import { T3ConnectProfilePage } from "../cloud/T3ConnectProfilePage";

const ClerkNativeViews: {
  readonly AuthView: typeof AuthViewType;
  readonly UserProfileView: typeof UserProfileViewType;
} | null = (() => {
  if (isExpoGoRuntime()) return null;
  try {
    const mod =
      require("@clerk/expo/native-components") as typeof import("@clerk/expo/native-components");
    if (!mod.AuthView || !mod.UserProfileView) return null;
    return { AuthView: mod.AuthView, UserProfileView: mod.UserProfileView };
  } catch {
    return null;
  }
})();

const USER_PROFILE_CUSTOM_PAGES = [
  {
    path: "t3-connect",
    // oxlint-disable-next-line t3code/no-untranslated-copy -- product name
    label: "Kilne Connect",
    icon: "globe",
    content: <T3ConnectProfilePage />,
  },
] satisfies UserProfileCustomPage[];

// Without cloud config the app has no entry point here and appLinking drops the deep link.
export function SettingsAuthRouteScreen() {
  return hasCloudPublicConfig() ? <ConfiguredSettingsAuthRouteScreen /> : null;
}

function ConfiguredSettingsAuthRouteScreen() {
  const gt = useGT();
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const navigation = useNavigation();
  const handleHostBack = () => navigation.goBack();
  // Once signed in, stay on the profile view so signing out pops back instead of
  // flashing the sign-in form.
  const [hasBeenSignedIn, setHasBeenSignedIn] = useState(isSignedIn === true);
  if (isSignedIn && !hasBeenSignedIn) setHasBeenSignedIn(true);

  // Clerk reports sign-out only through its auth store (the native profile view
  // and the T3 Connect page can both sign out), so this follows that store.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pops the navigator when Clerk's auth store reports a sign-out from the profile view or Connect page
  useEffect(() => {
    if (hasBeenSignedIn && isLoaded && isSignedIn === false) {
      navigation.goBack();
    }
  }, [hasBeenSignedIn, isLoaded, isSignedIn, navigation]);

  if (!ClerkNativeViews) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-sheet px-6">
        <Text className="text-center text-base font-semibold text-foreground">
          <T>Native Clerk account screens are unavailable in Expo Go</T>
        </Text>
        <Text className="text-center text-sm text-muted-foreground">
          <T>
            Connect directly to your Kilne environment via Settings → Environments, or use a custom
            Kilne build for cloud sign-in.
          </T>
        </Text>
        <Button label={gt`Back`} tone="secondary" onPress={handleHostBack} />
      </View>
    );
  }

  const { AuthView, UserProfileView } = ClerkNativeViews;
  return (
    <View collapsable={false} className="flex-1 overflow-hidden bg-sheet">
      {isLoaded ? (
        hasBeenSignedIn ? (
          <UserProfileView
            customPages={USER_PROFILE_CUSTOM_PAGES}
            isDismissible={false}
            onHostBack={handleHostBack}
          />
        ) : (
          <AuthView isDismissible={false} onHostBack={handleHostBack} />
        )
      ) : null}
    </View>
  );
}

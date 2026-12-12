import { resolveLocaleSelection } from "@t3tools/client-runtime/locales";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import type * as GtReactNativeModule from "gt-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { hasTurboModule } from "../native/optionalNative";
import { mobilePreferencesAtom } from "../state/preferences";
import { FormattingLocaleContext } from "./formattingLocale";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./locales";

type GtExports = typeof GtReactNativeModule;

function loadGtReactNative(): GtExports | null {
  if (!hasTurboModule("GtReactNative", { fallbackWhenUnshimmed: true })) return null;
  try {
    return require("gt-react-native") as GtExports;
  } catch {
    return null;
  }
}

const gtModule = loadGtReactNative();
const useGtLocale = gtModule?.useLocale ?? ((fallback = DEFAULT_LOCALE) => fallback);

type FallbackGt = ReturnType<GtExports["useGT"]>;
type FallbackGtOptions = Parameters<Extract<FallbackGt, (options: never) => unknown>>[0];

function formatFallbackHole(hole: unknown): string {
  if (typeof hole === "object" && hole !== null && !Array.isArray(hole)) {
    const values = Object.values(hole as Record<string, unknown>);
    if (values.length === 1) return String(values[0] ?? "");
  }
  return String(hole ?? "");
}

const fallbackTranslator = ((
  strings: TemplateStringsArray | FallbackGtOptions,
  ...holes: unknown[]
) => {
  if (!Array.isArray(strings)) return fallbackTranslator;
  return strings.reduce((result, chunk, index) => {
    const hole = index < holes.length ? formatFallbackHole(holes[index]) : "";
    return `${result}${chunk}${hole}`;
  }, "");
}) as unknown as FallbackGt;

// Screens import GT from here so the polyfills above always load first.
export const useGT: GtExports["useGT"] = gtModule?.useGT ?? (() => fallbackTranslator);

// Committed catalogs, so forks and offline installs never reach GT's CDN. English is the source.
// Required on demand: Metro runs every statically imported module at startup, and only one
// locale's catalog is ever used.
const CATALOGS: Readonly<Record<string, () => unknown>> = {
  es: () => require("./translations/es.json"),
  zh: () => require("./translations/zh.json"),
  "pt-BR": () => require("./translations/pt-BR.json"),
  fr: () => require("./translations/fr.json"),
  de: () => require("./translations/de.json"),
  ja: () => require("./translations/ja.json"),
  ko: () => require("./translations/ko.json"),
  pl: () => require("./translations/pl.json"),
  ru: () => require("./translations/ru.json"),
  sv: () => require("./translations/sv.json"),
};

gtModule?.initializeGT({
  defaultLocale: DEFAULT_LOCALE,
  locales: [...SUPPORTED_LOCALES],
  loadTranslations: async (locale: string) => CATALOGS[locale]?.() ?? {},
});

export function useLanguagePreference(): string {
  const preferences = useAtomValue(mobilePreferencesAtom);
  return AsyncResult.isSuccess(preferences)
    ? (preferences.value.language ?? DEFAULT_LOCALE)
    : DEFAULT_LOCALE;
}

/** Translates the app into the saved language; "system" follows the device. Mounted once in App. */
export function I18nProvider(props: { readonly children: ReactNode }) {
  const languagePreference = useLanguagePreference();
  const { catalogLocale, formattingLocale } = resolveLocaleSelection(
    languagePreference,
    // The device languages, not GT's getLocale(): that answers with the language on screen.
    gtModule ? gtModule.getNativeLocales() : [],
    SUPPORTED_LOCALES,
    DEFAULT_LOCALE,
  );
  if (!gtModule) {
    return (
      <FormattingLocaleContext value={formattingLocale}>{props.children}</FormattingLocaleContext>
    );
  }
  const GTProvider = gtModule.GTProvider;
  return (
    <GTProvider locale={catalogLocale} fallback={<View className="flex-1 bg-screen" />}>
      <DisplayedLocale catalogLocale={catalogLocale} formattingLocale={formattingLocale}>
        {props.children}
      </DisplayedLocale>
    </GTProvider>
  );
}

/**
 * GT keeps the current language on screen while another one's catalog loads, or when it fails to.
 * Dates follow the language on screen, not the one that was asked for.
 */
function DisplayedLocale(props: {
  readonly catalogLocale: string;
  readonly formattingLocale: string;
  readonly children: ReactNode;
}) {
  const displayedLocale = useGtLocale(props.catalogLocale);
  const [formattingLocale, setFormattingLocale] = useState(props.formattingLocale);
  if (displayedLocale === props.catalogLocale && formattingLocale !== props.formattingLocale) {
    setFormattingLocale(props.formattingLocale);
  }
  return (
    <FormattingLocaleContext value={formattingLocale}>{props.children}</FormattingLocaleContext>
  );
}

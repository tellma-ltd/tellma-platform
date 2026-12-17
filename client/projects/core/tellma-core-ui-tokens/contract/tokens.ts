// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The typed design-token contract — three tiers
 * (primitive → semantic → component) emitted to CSS custom properties.
 *
 * The TS contract is canonical; the brand CSS
 * (the Tellma Design System's tokens, https://claude.ai/artifact/UE2N6v8hntWxU9k8dLcQDo)
 * was the starting import. Values are
 * either literal CSS values or typed `Ref`s to other tokens (resolved to
 * `var(--…)` references by the emitter — see `refToVarName`). Ramp shapes
 * follow the brand reality (ink has 700/800/900 only; grey carries a 25
 * stop); the contract is explicitly a design-in-progress subset.
 */

/** A typed reference to another token, e.g. '{teal.600}' or '{status.error.fg}'. */
export type TmRef = `{${string}}`;

/**
 * A CSS value literal, or a `TmRef` to another token. The intersection keeps
 * the union from collapsing to `string`, so editors surface the ref form.
 */
export type TmTokenValue = TmRef | (string & NonNullable<unknown>);

/** Generic color ramp shape (brand ramps use subsets of these stops). */
export type TmColorRamp = Partial<
  Record<25 | 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900, string>
>;

/** The brand teal ramp (stops 50–900). */
export type TmTealRamp = Record<
  50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900,
  string
>;
/** The cool neutral grey ramp (stops 25–900); values may reference other tokens. */
export type TmGreyRamp = Record<
  25 | 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900,
  TmTokenValue
>;
/** The dark ink ramp — the brand carries only the 700/800/900 stops. */
export type TmInkRamp = Record<700 | 800 | 900, string>;

/** Per-status color triple (fg carries text/icon ink; bg/border tint the surface). */
export interface TmStatusColors {
  /** The status ink — carries text and icons. */
  readonly fg: TmTokenValue;
  /** The tinted surface behind status content. */
  readonly bg: TmTokenValue;
  /** The border tint around status content. */
  readonly border: TmTokenValue;
}

/**
 * One categorical colour slot: a solid hue and a tinted pair for text. A
 * slot keeps its place across releases, so a chart series or an avatar
 * keeps its colour; a distribution re-brands a slot's values, never the
 * order.
 */
export interface TmCategoricalTone {
  /** A solid hue for chart marks; never carries text. */
  readonly mark: TmTokenValue;
  /** A pale background of the hue. */
  readonly tint: TmTokenValue;
  /** Text on `tint`, at a contrast of at least 4.5:1. */
  readonly onTint: TmTokenValue;
}

/**
 * Everything scheme-dependent, one instance per scheme (light/dark). Dark
 * mode is a second base scheme, not a separate mechanism. Primitives are
 * scheme-invariant — `--white` is always white, `--grey-900` always the
 * darkest grey — so each scheme expresses its whole appearance through
 * these semantic roles.
 */
export interface TmSchemeColors {
  /** Value of the CSS `color-scheme` property inside the scheme's scope. */
  readonly colorScheme: 'light' | 'dark';
  /** Text ink roles, strongest to most muted, plus the on-dark and link inks. */
  readonly text: {
    readonly strong: TmTokenValue;
    readonly body: TmTokenValue;
    readonly secondary: TmTokenValue;
    readonly muted: TmTokenValue;
    readonly onDark: TmTokenValue;
    readonly link: TmTokenValue;
  };
  /** Background surface roles, from the page canvas to hover/selected states. */
  readonly surface: {
    readonly page: TmTokenValue;
    readonly subtle: TmTokenValue;
    readonly sunken: TmTokenValue;
    readonly card: TmTokenValue;
    readonly inverse: TmTokenValue;
    readonly hover: TmTokenValue;
    readonly selected: TmTokenValue;
    /** A light paper ground that stays light in every scheme, so dark ink drawn on it, such as a signature, stays visible. */
    readonly paper: TmTokenValue;
  };
  /** Border inks by emphasis, plus the divider. */
  readonly border: {
    readonly subtle: TmTokenValue;
    readonly default: TmTokenValue;
    readonly strong: TmTokenValue;
    readonly divider: TmTokenValue;
  };
  /**
   * Text-selection highlight (`::selection`). Flat colors only — the CSS
   * highlight pseudo-elements ignore `background-image`, so a gradient
   * cannot apply here.
   */
  readonly selection: {
    readonly bg: TmTokenValue;
    readonly text: TmTokenValue;
  };
  /** Interactive action colors: the primary surface trio, its text ink, and the accent. */
  readonly action: {
    /** Teal surface that CARRIES TEXT (buttons, solid badges). */
    readonly primary: TmTokenValue;
    readonly primaryHover: TmTokenValue;
    readonly primaryActive: TmTokenValue;
    readonly onPrimary: TmTokenValue;
    /** Brand-identity teal — decorative fills/borders only, never text. */
    readonly accent: TmTokenValue;
  };
  /** Status color triples for success/warning/error/info. */
  readonly status: {
    readonly success: TmStatusColors;
    readonly warning: TmStatusColors;
    readonly error: TmStatusColors;
    readonly info: TmStatusColors;
  };
  /** The scheme-dependent half of the shared form-field group. */
  readonly field: {
    readonly bg: TmTokenValue;
    readonly bgDisabled: TmTokenValue;
    readonly bgFilled: TmTokenValue;
    readonly border: TmTokenValue;
    readonly borderHover: TmTokenValue;
    readonly borderFocus: TmTokenValue;
    readonly borderInvalid: TmTokenValue;
    /**
     * The soft glow a focused field paints outside its border. A field
     * carries this instead of the offset two-layer focus ring buttons use,
     * so a dense form does not fill with halos of page background. It has
     * to be scheme-dependent: the light value is an opaque teal tint, while
     * on dark only a translucent teal reads as a glow rather than a plate.
     */
    readonly focusHalo: TmTokenValue;
    readonly text: TmTokenValue;
    readonly textDisabled: TmTokenValue;
    /**
     * A field's placeholder text. It carries words, unlike the field's icon
     * and its disabled text, so it reads at 4.5:1 or more on the field and
     * on the filled field.
     */
    readonly placeholder: TmTokenValue;
    readonly icon: TmTokenValue;
  };
  /**
   * Eight hues that tell things apart — chart series and keyed avatars —
   * emitted as `--categorical-<slot>-mark`, `-tint` and `-on-tint`. Every
   * other surface keeps the brand's roles.
   */
  readonly categorical: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, TmCategoricalTone>>;
  /**
   * A seven-step magnitude ramp, step 1 the faintest against the scheme's
   * surface, emitted as `--sequential-<step>`. Per scheme because the light
   * ramp runs pale to dark and the dark ramp the reverse.
   */
  readonly sequential: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, TmTokenValue>>;
}

/** The full token document (one preset = one TmTokens instance). */
export interface TmTokens {
  /** Primitive tier: raw brand values (ramps, radius, spacing, type, shadows, motion). */
  readonly primitive: {
    readonly color: {
      readonly ink: TmInkRamp;
      readonly teal: TmTealRamp;
      readonly grey: TmGreyRamp;
      readonly white: string;
    };
    readonly radius: {
      readonly xs: string;
      readonly sm: string;
      readonly md: string;
      readonly lg: string;
      readonly xl: string;
      readonly full: string;
    };
    readonly space: Record<0 | 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12 | 16 | 20 | 24, string>;
    readonly font: {
      readonly sans: string;
      readonly arabic: string;
      readonly mono: string;
      /**
       * The multi-script UI stack emitted as `--font-ui`: brand family names
       * in fallback order, generic families last. Each glyph resolves to its
       * script's face via the faces' `@font-face` `unicode-range`s, so mixed
       * Arabic/Latin/etc. lines render every brand face at once. Names whose
       * faces no installed locale pack registers are skipped harmlessly, so
       * the stack lists every brand script face up front.
       */
      readonly ui: readonly string[];
      readonly size: {
        readonly xs: string;
        readonly sm: string;
        readonly base: string;
        readonly lg: string;
      };
      readonly weight: {
        readonly regular: string;
        readonly medium: string;
        readonly semibold: string;
        readonly bold: string;
      };
      readonly leading: {
        readonly tight: string;
        readonly snug: string;
        readonly body: string;
        readonly arabic: string;
      };
    };
    readonly border: { readonly width: string };
    readonly shadow: {
      readonly xs: string;
      readonly sm: string;
      readonly md: string;
      readonly lg: string;
    };
    readonly motion: {
      readonly durationFast: string;
      readonly durationNormal: string;
      readonly durationSlow: string;
      readonly easeStandard: string;
      readonly easeOut: string;
      readonly easeInOut: string;
    };
  };
  /** Semantic tier: role tokens referencing primitives, per color scheme where needed. */
  readonly semantic: {
    readonly colorScheme: {
      readonly light: TmSchemeColors;
      readonly dark: TmSchemeColors;
    };
    readonly focusRing: {
      readonly width: string;
      readonly color: TmTokenValue;
      readonly offset: string;
      /** Thickness of the field focus glow (see `TmSchemeColors.field.focusHalo`). */
      readonly haloWidth: string;
    };
    /**
     * Scheme-independent half of the form-field group (sizing/typography).
     *
     * Four properties form the size ladder — height, control font size,
     * inline padding and the label-to-control gap — because shrinking the
     * box alone leaves a dense field looking like a squeezed comfortable
     * one. Label and hint type stay fixed across sizes: they are chrome
     * around the control, not part of it.
     *
     * Naming: the `Sm`/`Lg` suffix kebabs cleanly (`heightSm` →
     * `--field-height-sm`), but two adjacent capitals do NOT (`paddingXSm`
     * would emit `--field-padding-xsm`). The padding variants are therefore
     * spelled `paddingXsm`/`paddingXlg`, matching `--button-padding-xsm`.
     */
    readonly formField: {
      readonly radius: TmTokenValue;
      readonly height: string;
      readonly heightSm: string;
      readonly heightLg: string;
      readonly paddingX: string;
      readonly paddingXsm: string;
      readonly paddingXlg: string;
      readonly paddingY: string;
      readonly fontSize: TmTokenValue;
      readonly fontSizeSm: string;
      readonly fontSizeLg: string;
      readonly labelGap: string;
      readonly labelGapSm: string;
      readonly labelGapLg: string;
      readonly labelFontSize: string;
      /**
       * The label's line height. It does not follow the language's leading,
       * so a field, and a row or band of fields, is as tall in every
       * language.
       */
      readonly labelLineHeight: TmTokenValue;
      readonly hintFontSize: TmTokenValue;
      /** Size of the in-field glyph that marks an invalid control. */
      readonly errorIconSize: string;
      /**
       * Dropdown row height, shared by every list a field drops (select,
       * entity picker). It sits in the FIELD group rather than each
       * component's so one step drives the whole control and its list — a
       * dense select with comfortable rows is neither.
       */
      readonly optionHeight: string;
      readonly optionHeightSm: string;
      readonly optionHeightLg: string;
    };
    /**
     * Language-keyed line-height, emitted as `[lang]:lang()` rules that
     * re-point `--leading-ui` AND apply `line-height: var(--leading-ui)`
     * at EXPLICITLY marked lang roots (the `lang` attribute on the root or
     * an island), inheriting below. Applying at marked roots only — never
     * per element — keeps the standard inheritance-based app override
     * intact (a `body { line-height }` flows through its subtree), while
     * the property application is what lets a marked island re-lead at any
     * depth (line-height inherits by computed value, so re-pointing the
     * variable alone would never reach below the root). Leading is a
     * line-box property — unlike the font stack it cannot follow scripts
     * per glyph — so it keys on content language; distributions set the
     * root `lang` attribute when switching locale.
     */
    readonly leadingByLang: Readonly<Record<string, TmTokenValue>>;
  };
  /** Component tier: `--<component>-<key>` variables referencing semantic tokens. */
  readonly component: Record<string, Record<string, TmTokenValue>>;
}

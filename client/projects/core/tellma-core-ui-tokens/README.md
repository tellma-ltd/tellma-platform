# @tellma/core-ui-tokens

The design-token layer: a typed `TmTokens` contract, the brand default
preset, a tokens→CSS emitter, and a shipped validation gate.

- **Contract + preset** — three tiers (primitive ramps → semantic roles →
  component variables), light and dark as two instances of the same scheme
  shape, one multi-script font stack, language-keyed leading.
- **The size ladder** — `sm`/`md`/`lg`, in the `formField` group because
  every control on it (fields, buttons, selects, entity pickers, grids)
  reads the same step. Each step carries FOUR properties — control height,
  control font size, inline padding, label gap — plus the row height of any
  list a field drops. Height alone is not a density axis: a short box with
  comfortable type and padding reads as a squeezed comfortable control.
  The shipped default is `sm`; `provideTellmaForms({ formFieldDefaults })`
  moves it, and each component's `size` input overrides one instance.
- **Colour groups for data** — `categorical` (eight slots, each a solid
  `mark` for chart series plus a `tint`/`onTint` pair for keyed avatars) and
  `sequential` (a seven-step magnitude ramp over the brand teal, step 1 the
  faintest). Both live in the scheme shape because the component tier emits
  once, in `:root`, while these need their own values in dark. A slot keeps
  its place across releases, so a series or an avatar keeps its colour; a
  distribution re-brands a slot's values in `@layer tm.theme`, never the
  order.
- **Kebab hazard** — the emitter splits `heightSm` into `--field-height-sm`
  but leaves two ADJACENT capitals joined, so `paddingXSm` would emit
  `--field-padding-xsm`. Keys whose name would hit that are spelled the way
  they emit (`paddingXsm`), or reordered so the capitals separate
  (`plainCellPaddingX`, not `cellPaddingXPlain`). A name that misses is not a
  fallback: the unresolvable `var()` invalidates the whole declaration at
  computed-value time. **`tokens:check` gates this** — it scans every library
  stylesheet and every component source's inline styles and fails on any
  `var(--…)` no token emits and no component binds, because nothing else in
  the stack notices. A read with a fallback is checked too: a name nothing
  declares makes its fallback the only value that ever applies.
- **Component variables are internal**, except the few a consumer may set:
  `--icon-size` (a container sizing the icons inside it),
  `--icon-stroke-width` (a host that needs a heavier glyph),
  `--counter-halo` (the host of an overlay counter, set to the colour the
  counter sits on), `--toast-offset-block-start` (the app shell, to keep
  toasts clear of its top bar) and `--busy-overlay-delay` (how long the busy
  overlay blocks invisibly before its scrim shows). The `--chip-*` group is
  the one group a consumer may read, for chip-shaped controls of its own.
- **Emitter** — `tmEmitCss(tokens)` produces a static stylesheet; every sheet
  opens with `@layer tm.base, tm.theme;` so load order can never change
  which layer wins. A distribution themes by emitting its delta into
  `tm.theme`, or at runtime via `setProperty` (inline styles beat both
  layers).
- **Nested dark scopes** — a custom property resolves its `var()`s where it
  is declared, so a component variable declared only on `:root`
  (`--badge-neutral-bg: var(--surface-sunken)`) would carry the light
  value into a `[data-theme=dark]` element inside a light page. The dark
  block therefore restates every shared variable that reaches a scheme
  colour, and such a scope (the report studio's panel) paints its
  components in dark. A distribution delta to one of those variables
  applies to a nested scope only if it is stated for `[data-theme=dark]`
  too.
- **Text roles** — `text.secondary` and `text.muted` both carry words, so
  each reads at 4.5:1 or more on the page, subtle, sunken, card and hover
  surfaces in both schemes; the unit tests check those five. `text.muted`
  is not for a selected or highlighted fill (a selected row, the selection,
  a grid's range highlight), where the dark scheme's reads under 4.5:1:
  text there takes `text.secondary`.
- **Gate** — `tmValidateTokens(tokens)` runs at build time *and* ships as
  runtime code (for admin-authored token documents): every emitted `var()`
  reference must resolve within its scheme, including the `:lang()` leading
  map. Color-contrast accessibility is exercised by the axe browser battery
  over the rendered components, not by token validation.
- **Tokens as data** — `generated/tm-tokens.schema.json` (shipped in the
  package) is the language-neutral JSON Schema of the contract, for
  validating token documents that arrive as data rather than TypeScript.

A non-theming app needs only the emitted `css/tellma-default.css` added to
its styles — the TypeScript entry point stays out of the bundle unless
imported.

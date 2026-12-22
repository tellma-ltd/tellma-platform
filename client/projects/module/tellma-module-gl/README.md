# @tellma/module-gl

The general ledger pack's client: the browser side of the server's `gl` feature
(`Tellma.Module.Gl`). A distribution that composes the GL module lists its feature in
`provideTellma`, before its own:

```ts
import { tmGlFeature } from '@tellma/module-gl';

provideTellma({ metadata: tellmaMetadata, languages: [tmEnglish(), tmArabic()], features: [tmGlFeature(), acmeFeature] });
```

| Entry point | Holds | Loads |
|---|---|---|
| `@tellma/module-gl` | `tmGlFeature()`, the feature: the launcher's Financials section (`Gl_Nav_Financials`, ordered first), which stays empty, and is dropped, until a distribution's pages and reports fill it; the centers; and the `network` and `scale` icons they draw. `tmGlCenters`, the centers' declaration: the entry under Administration at order 30 and the details layout; its lazy part, the search page's columns (Code, Name, Center type, Active) ordered by code and the picker's description (code and type), loads with the entity metadata in a chunk of its own | with the app's first frame |
| `@tellma/module-gl/centers` | `TmGlCenterDetails`, the Centers page's layout (a card of the stock fields, then the audit card), and `TmGlCenterFields`, the stock fields as a field group: the name, the code with its hint (`Gl_Center_CodeHint`), the type and the parent, whose picker offers grouping centers (`Abstract` or `BusinessUnit`) only | with the first center's page |

The centers' search page opens as a tree, since the metadata gives the entity a parent, and
offers Delete with descendants beside Delete. The server's cycle and grouping rules land on the
Parent field. The strings are the GL module's server resources, so the package ships none of its
own.

## Overriding the centers

A distribution that extends the center (a `MyCenter` with a manager, say) patches the declaration
in its own feature's `overrides`, member by member, and reuses the stock fields in its layout:

```ts
export const acmeFeature = tmFeature({ key: 'acme', overrides: [centersOverride] });

export const centersOverride = tmEntity('gl.Center', {
  columns: ['Name', 'Code', 'CenterType', 'Manager', 'IsActive'],
  details: () => import('./my-center-details'),
});

@Component({
  selector: 'acme-my-center-details',
  imports: [TmDetailsKit, TmGlCenterFields],
  template: `<tm-details-card><tm-gl-center-fields /><tm-field path="Manager" /></tm-details-card><tm-details-audit />`,
})
export default class MyCenterDetails {}
```

## Budgets

`package.json`'s `tellma.budgetsInKb` holds each entry point's gzip ceiling, which the size check
(`pnpm run size:check`) enforces after a build, with the reason for each in `budgetNotes`.

## Build and test

```sh
pnpm exec ng build module-gl
pnpm exec ng test module-gl
```

The build compiles against the built `@tellma/core` and `@tellma/core-ui` in `dist/`, as a
consumer would, so they build first (`pnpm run build` orders the workspace's packages by their
dependencies). The tests compile everything from its sources.

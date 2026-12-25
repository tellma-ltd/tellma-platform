# Spec: Tenant Settings, Localization, and the Version Cache

- **Author:** Ahmad Akra
- **Date:** 4 September 2026

**Status:** Implemented. This spec is kept in line with what ships and with what has been decided.

## Context

Every request a tenant makes needs three things before any business statement runs: the tenant's
configuration (its languages, calendars, time zone, display names, and the settings its packs
declare), the caller's culture and calendar for messages and formatting, and the assurance that
whatever the instance holds in memory — settings, permissions, preferences, reference lists — is
still what the database holds. This spec ships the machinery for all three: the two settings
tables and their typed read path, the language and calendar catalogues with per-request
negotiation, the ICU-backed resource pipeline, and the version-tag cache that keeps every
application instance fresh without a message bus.

The cache design is the load-bearing part. One application database per tenant is served by many
stateless instances, so an in-process cache is only safe when the database itself carries the
invalidation signal. That signal is a small non-temporal table of opaque tags, read at the head of
every round trip, after spec 0012's schema guard, and bumped as the last statement before every
commit — by the batch executor of spec 0012, from declarations on entity classes, never by service
code. A service author cannot forget to bump a tag because no service ever bumps one.

The spec builds on the existing engine and conventions: spec 0008 fixes `today()` as the current
date in the tenant's zone and `TimeZone` as the backend zone name (spec 0008 §10.6, §13.1),
reserves the calendar codes `'gc'`, `'uq'`, `'et'` (spec 0008 §10.4), and keys its caches on schema
identity (spec 0008 §16); spec 0001 supplies the standalone table types and the reserved seed
band; spec 0007 supplies `DeploymentIdentity`. The batch abstraction, the entity contract, the
request context, the connect prologue, and the securables registry are defined by the concurrent
specs 0011, 0012, 0014 and 0015; this spec consumes them by contract name and restates only the
members it uses.

Two axes that are easy to conflate are kept apart throughout: the tenant's **content languages**
(at most three, deciding which `Name1`, `Name2`, `Name3` column holds which language) and the
request's **culture** (any language the distribution ships strings for, deciding resource lookup
and formatting). An English-speaking auditor at an Amharic tenant reads English messages over
Amharic content. Likewise the **tenant time zone** (binding `today()`, a business fact) is kept
apart from the **display zone** (a per-request formatting choice).

The settings edit endpoint ships here as `SettingsService`, so that the settings row, its cache
and its save are one design; the user's own preferences (`core.UserPreferences`, the typed
preference columns on `core.Users`) belong to spec 0014, and the permission cache's value type to
spec 0014 as well — this spec supplies the cache primitive and the tags they validate against.

## Goals / Non-goals

**Goals**

- Ship `core.VersionTags`, the user-level tags on `core.UserStamps` (spec 0014 §3.3 owns the table),
  the attributes that map written tables to tags, the registry, the prelude, guard and bump
  statements the executor emits, the per-kind mismatch policies, the wire form, and the migrator
  seed.
- Ship `VersionedCache<TKey, TValue>` — a private, bounded, single-flight, metered in-process cache
  validated by tags — and the four cache kinds built on it.
- Ship `[Cacheable]`: whole-table reference lists shared by every reader, loaded on the round trip
  the consumer already needed, with a per-entity tag the client caches on.
- Ship `core.Settings` and `core.SettingEntries`, `SettingKey<T>` with its descriptors and
  categories, `TenantSettings` and its client view, the cold load that rides the connect round
  trip, and `SettingsService` with a field-masked save stamped per entry.
- Ship the language catalogue with each language's regions and native digits, the distribution's
  declaration, the tenant's validation, the tenant's default region and digits, the
  `MultilingualShape` that keys the Queryex schema, `[Multilingual]` semantics and labels.
- Ship `ICalendarSystem` with `gc`, `uq`, `et`, the Umm al-Qura month table `core.CalendarMonths`,
  calendar-aware formatting, the time-zone rules, and per-request negotiation of culture, calendar
  and display zone through the request context.
- Ship value sets: named enums over string properties (languages, calendars, time zones,
  regions) with build-time values and labels, the zone set derived from Queryex's zone table.
- Ship `Resources/Strings.resx` conventions and `IcuStringLocalizerFactory`.
- Ship the string pack: the deployment's shared resources as one JSON document per offered
  language, emitted into the client bundle, from which the SPA renders every server code and label
  itself.
- Write this spec's sections of the client metadata: languages, calendars, setting keys and
  categories (§1.2).

**Non-goals (explicitly out of scope)**

- **The batch executor, emitter and analyzers** that emit this spec's statements (spec 0012).
- **The connect prologue, the permissions cache value and `core.UserPreferences`** (spec 0014).
- **The pipeline that declares dependencies, re-runs once, projects `[Cacheable]` and nulls gated
  slots** (spec 0015); **the routes, headers and problem mapping** on the wire (spec 0016).
- **Number-to-words and other language utilities, and fonts** — Locale packs, later. The SPA's own
  strings are the client workspace's; the server's reach it through the string pack (§10.4).
- **A pack-level language declaration** — deferred; the surfaces below leave room for it.
- **The Queryex `'uq'` emission** — spec 0010 Part F (§F.11); this spec owns the month table it
  reads (§8.2).
- **The client metadata container and its emit; the settings page** — spec 0024 §3 and spec 0032
  §7; this spec writes its sections (§1.2).
- **Ethiopian calendar rendering in Excel number formats** — impossible in Excel; spec 0019 renders
  text.

## 1. Placement and architecture

### 1.1 Projects, namespaces, edges

Contract blocks are C# sketches: names and shapes are normative; `using` directives, XML
documentation, cancellation-token parameters (but for §3.1's cache loads), method bodies and
accessibility details are omitted, so a block is never pasted into code. SQL statements are the exact
shape to emit.

| Project | What this spec adds | Dependency edges |
|---|---|---|
| `Tellma.Core.Abstractions` | Namespaces `Tellma.Core.Abstractions.Caching` (tags, snapshot, registry, cache contracts, `CacheTelemetryNames`), `.Settings` (`SettingKey<T>`, `TenantSettings`, `TenantSettingsForClient`, `TenantSettingsDetails`, `SettingKeyDescriptor`, `SettingCategoryDescriptor`, `SettingValueType`, `TenantSettingsPatch`, `SettingsSaveResult`, `MultilingualShape`, the entities `Settings` and `SettingEntry`), `.Localization` (`LanguageInfo`, `LanguageFormats`, `DigitStyle`, `ILanguageCatalog`, `ILabelProvider`, `LocalizationContext`, `ILocalizationNegotiator`, `LocalizationScope`, `CoreStrings`, `IStringPackProvider`, `StringPack`, `ValueSetAttribute`, `ValueSetEntry`, `ValueSetDescriptor`, `IValueSetRegistry`, `CoreValueSets`, `LocalizationTelemetryNames`), `.Calendars` (`ICalendarSystem`, `ICalendarRegistry`, `CalendarCodes`, `DateStyle`); `VersionTagList` in `.TableTypes` | `Tellma.Core.Queryex` only (existing edge); BCL `System.Text.Json`, `System.Globalization` |
| `Tellma.Core` | Folders `Caching/` (`VersionedCache`, `VersionTagRegistry`, `VersionTagSnapshots`, `UserVersionTagSnapshots`, the prologue and epilogue contributors, `CacheableEntityStore`, `CacheableEntities`), `Settings/` (`TenantSettingsStore`, `TenantSettingsCache`, `SettingKeyRegistry`, `SettingsService`, `SettingsClientAssetContributor`, the `core.settings` provisioning step), `Localization/` (`LanguageCatalog`, `LocalizationNegotiator`, `LabelProvider`, `IcuStringLocalizerFactory`, `StringPackComposer`, `ValueSetRegistry`), `Calendars/` (`GregorianCalendarSystem`, `UmAlQuraCalendarSystem`, `EthiopianCalendarSystem`, `CalendarRegistry`, the `core.CalendarMonths` model and seed), `Resources/Strings.resx` and satellites | adds `MessageFormat` 8.0.0, `Microsoft.Extensions.Caching.Memory`, `Microsoft.Extensions.Localization`, `Microsoft.AspNetCore.DataProtection.Abstractions` (`IDataProtectionProvider`, registered by spec 0011's web host; optional elsewhere, §5.3) |
| `Tellma.Core.Migrator` | Runs the `core.VersionTags` seed on every `migrate` and the wholesale bump after a run that changed the database (§2.8) | unchanged |
| `test/core/Tellma.Core.Tests`, `test/core/Tellma.Core.IntegrationTests` | The suites of §12 | unchanged |
| `test/shared/Tellma.Testing.Resources` | The resource-audit helper of §12, referenced by every suite that owns a `Strings.resx` | new; BCL only |

Everything in `Tellma.Core.Abstractions` stays EF-free and framework-free; the one framework
type a contract names, `System.Text.Json.JsonElement`, is BCL. `IStringLocalizer` is not named in
Abstractions: a pack references `Microsoft.Extensions.Localization.Abstractions` itself and
addresses Core's strings through `CoreStrings` (§10.1).

### 1.2 Composition

`CoreFeature` (spec 0011's `ITellmaFeature`, added unconditionally) contributes, through spec
0011's `FeatureContribution`:

- **Models** (`Model<T>()`, Core's internal extension, spec 0011 §2.2): the EF configurations of
  `Settings`, `SettingEntry`, `core.VersionTags`, `core.CalendarMonths` (with its seed, §8.2). Spec
  0014 §3.3 owns `core.UserStamps`, its tag columns included.
- **Singletons** (`Singleton<,>()`): `IVersionTagSnapshots`, `IUserVersionTagSnapshots`,
  `IVersionTagRegistry`, `ISettingKeyRegistry`, `ILanguageCatalog`, `ILocalizationNegotiator`,
  `ILabelProvider`, `IStringPackProvider`, `ICalendarRegistry`, `IValueSetRegistry`; and the two
  stores `TenantSettingsStore` and `CacheableEntityStore` as concrete singletons.
- **Scoped services** (`Scoped<,>()`): `ITenantSettingsCache` and `ICacheableEntities`, the
  façades over those stores that hold the scope's `ITenantDatabase` and snapshot (§3.2); the
  prelude and bump contributors of §2.5 and the cold-load contributor of §5.7, as spec 0012's
  `IDataBatchContributor`.
- **Request context:** `IRequestContextInitializer` at `Order` 200 (§9.3).
- **Client event:** `ClientEvent("cache.changed")` (§2.5).
- **Calendars:** `Calendar<GregorianCalendarSystem>()`, `Calendar<UmAlQuraCalendarSystem>()`,
  `Calendar<EthiopianCalendarSystem>()`.
- **Service and securables:** `ApiService<SettingsService>()`; `Securables(...)` for
  `core.Settings.General` and every `core.Settings.<Category>` of §5.5.
- **Provisioning:** `ProvisioningStep<SettingsProvisioningStep>()` (§5.7).
- **Client metadata:** `SettingsClientAssetContributor` as spec 0024 §3.2's
  `IClientAssetContributor` (below).
- **Startup checks:** the `IStartupCheck`s of §1.3.

**Client metadata.** When spec 0024's emit runs, `SettingsClientAssetContributor` writes four
sections of the Core chunk:

- **`languages`** — `ILanguageCatalog.Offered` in declaration order. Each entry carries the code,
  native name and direction, plus the language's formats (§7.1): the distribution's default
  region, the offered regions in ordinal order, and the native digit system (`null` when the
  language's digits are Latin).
- **`calendars`** — `ICalendarRegistry.Codes`.
- **`settingKeys`** — `ISettingKeyRegistry.Describe()` (§5.3), in registry order.
- **`settingCategories`** — `ISettingKeyRegistry.Categories` (§5.3), in tab order.

The Core chunk is served anonymously (spec 0024 §6), so every key's code default is public. A
`Secret` key has none (§5.3).

**Example —** Acme's Arabic entry:

```json
{ "code": "ar", "nativeName": "العربية", "dir": "rtl", "region": "SA",
  "regions": ["AE", "BH", "DJ", "DZ", "EG", "ER", "IL", "IQ", "JO", "KM", "KW", "LB", "LY",
              "MA", "MR", "OM", "PS", "QA", "SA", "SD", "SO", "SS", "SY", "TD", "TN", "YE"],
  "nativeDigits": "arab" }
```

The same emit writes the string packs (§10.4).

The distribution author's whole surface is:

- two builder calls on spec 0011's `TellmaBuilder`: `Languages(codes)` and
  `AddLanguage(info, formats)`;
- three calls per feature on spec 0011's `FeatureContribution`: `SettingKeys(declaringType)`,
  `Calendar<TCalendar>()` and `ValueSet(descriptor)` (§7.7).

`AddTellma` replaces the framework's `IStringLocalizerFactory` with `IcuStringLocalizerFactory`
(§10.2).

### 1.3 Startup checks

All report into spec 0011's realised gate as `CompositionProblem`s; none throws on its own.

- **Version-tag registry**: every name has one of the two forms of §2.1; `entity:` names come
  only from `[Cacheable]`; no two entities yield one `entity:` name; every `[BumpsUserVersionTag]`
  names an `int` property of its entity; every raw-SQL site the analyzer of spec 0012 flags for a
  user-level table declares `SqlOptions.UserIds`.
- **Cacheable entities**: the checks of §4.2.
- **Setting keys**: the grammar, uniqueness, type, default, group, `References` and `Secret` rules
  of §5.3.
- **Languages**: every declared code is in the catalogue or added by `AddLanguage`; a declared
  region is one of its language's `Regions` (§7.2); the `Tellma.Core` satellite assembly of every
  declared non-English code is present; catalogue symbols are unique.
- **String pack** (`core.string-pack`): no `Strings` key is declared by two composed assemblies
  (§10.4).
- **Calendars**: registered codes are unique, lower-case, ≤ 16 characters; `gc`, `uq`, `et`
  are present and agree with spec 0008's reserved codes.
- **Value sets**: the rules of §7.7. The `core.time-zones` check, a warning rather than a problem,
  logs `TimeZoneUnresolvable(id)` for each `core.TimeZone` id this host's tzdata cannot resolve
  (`TimeZoneInfo.TryFindSystemTimeZoneById`), the sign of a container image with stale tzdata.
- **Globalization mode**: the ICU requirement is spec 0011 §2.3's built-in `core.globalization`
  check, registered by `AddTellma` itself rather than contributed here.

## 2. Version tags

### 2.1 Vocabulary and names

A **version tag** is an opaque `Guid` compared for equality only, never ordered or indexed,
generated by the application (one fresh value per batch), stored in `uniqueidentifier` columns.
"Version tag" is the only word: *ETag* is reserved for HTTP validators on the blob endpoint,
*fingerprint* is reserved for content hashes (the securables registry's), and *version* alone
collides with the Queryex version. The per-shape constant a client-facing DTO carries is
its **format version** (§2.7); it is never stored.

Tenant-level tags live in `core.VersionTags`, one row per name:

| Name | Bumped by writes to | Read by |
|---|---|---|
| `settings` | `core.Settings`, `core.SettingEntries` | the settings cache, schema-shape selection, negotiation |
| `permissions` | `core.Roles`, `core.Permissions` (spec 0014 declares); `SettingsService.Save` when a language column changed (§6.3) | the permissions cache, together with the user's `PermissionsTag` |
| `entities` | any `[Cacheable]` entity's table (composite) | the client: "some cached list changed" |
| `entity:<EntityName>` | that entity's table; `SettingsService.Save`, for every such name, when a language column changed (§6.3) | the server list cache; the client's per-entity list |
| pack names | tables carrying `[BumpsVersionTag("<name>")]` | the pack's own caches |

User-level tags are two columns of `core.UserStamps` (spec 0014 §3.3): `PermissionsTag`, bumped by
writes to that user's `core.RoleMemberships` rows, and `PreferencesTag`, bumped by writes to the
user's own `core.Users` row, `core.UserPreferences` and `core.NotificationPreferences`. Permissions
are validated at **two levels**: a role or permission edit changes what every member may do and
bumps the tenant `permissions` tag; a membership edit changes one user and bumps that user's
`PermissionsTag`; a permissions cache entry is valid only when both match.

**Name grammar.** A name has one of two forms, both at most 128 characters
(`VersionTagNames.MaxNameLength`) and compared ordinally. A plain tenant-level name — the three
platform names and every pack name — is lower-case ASCII, `^[a-z][a-z0-9.-]*$`. An entity name
is the reserved prefix `entity:` followed verbatim by the entity's name, spec 0012's
`EntityMetadata.Name` (`entity:gl.Center`), produced only by `VersionTagNames.ForEntity`;
`[BumpsVersionTag("entity:…")]` written by hand fails the startup gate.

### 2.2 Contracts

```csharp
// Tellma.Core.Abstractions.Caching
public sealed record VersionTag(Guid Value)             // equality only; Guid.Empty = never read
{
    public static VersionTag None { get; }
    public static VersionTag New();                     // application-generated
    public string ToWire(int formatVersion);            // "{formatVersion}.{Value:N}"
}

public static class VersionTagNames
{
    public const string Settings = "settings";
    public const string Permissions = "permissions";
    public const string Entities = "entities";
    public const string EntityPrefix = "entity:";
    public const int MaxNameLength = 128;
    public static string ForEntity(string entityName);
}

public enum UserVersionTagNames { Permissions, Preferences }   // columns PermissionsTag, PreferencesTag on core.UserStamps

public sealed record VersionTagSnapshot(                // tenant-level names only
    int TenantId, IReadOnlyDictionary<string, VersionTag> Tags, DateTimeOffset ReadAtUtc)
{
    public VersionTag this[string name] { get; }        // None when absent
    public bool Has(string name);                       // false = the kind is uncacheable on this instance
}

public interface IVersionTagSnapshots
{
    VersionTagSnapshot Current(int tenantId);
    void Replace(VersionTagSnapshot snapshot);          // by the executor after every batch; tenant entries only
}

public sealed record UserVersionTagSnapshot(            // the caller's two core.UserStamps columns
    int TenantId, int UserId, VersionTag Preferences, VersionTag Permissions, DateTimeOffset ReadAtUtc);

public interface IUserVersionTagSnapshots
{
    UserVersionTagSnapshot? Current(int tenantId, int userId);   // null until the user's first connect on this instance
    void Replace(UserVersionTagSnapshot snapshot);      // by the executor after every batch that carried a connect prologue
}

public enum VersionTagMismatchPolicy { Rerun, Refresh }

public sealed record VersionTagDependency(
    string Name, VersionTag ExpectedTag, VersionTagMismatchPolicy OnMismatch);

public interface IVersionTagRegistry                    // built at composition from the EF model's attributes plus the platform's fixed rules for the two non-entity preference tables; validated at the startup gate
{
    IReadOnlyList<string> Names { get; }
    VersionTagEffects Resolve(IReadOnlySet<TableName> writtenTables);
}

public sealed record VersionTagEffects(
    IReadOnlyList<string> TenantNames, IReadOnlyList<UserVersionTagRule> UserRules);

public sealed record UserVersionTagRule(                // core.UserPreferences and core.NotificationPreferences -> Preferences, "UserId" are fixed rules
    TableName Table, UserVersionTagNames Column, string UserIdColumn);

// Tellma.Core.Abstractions.Entities (declared with spec 0012's entity contract; semantics here)
public sealed class BumpsVersionTagAttribute(string name) : Attribute;   // on entity class, repeatable, inherited

public sealed class BumpsUserVersionTagAttribute(
    UserVersionTagNames column, string userIdProperty = "UserId") : Attribute;   // on entity class, repeatable, inherited

public sealed class CacheableAttribute(int MaxRows = 0) : Attribute;   // on entity class, inherited; 0 = CacheOptions.EntityMaxRowsDefault

// Tellma.Core.Abstractions.TableTypes — [TableType] standalone shape beside IdList and StringList; physical [dbo].[VersionTagList_<hash8>]
public sealed class VersionTagList
{
    public string Name { get; set; }                    // nvarchar(128); key
    public Guid? Tag { get; set; }                      // uniqueidentifier; null = lock the row, compare nothing (§2.5)
    public bool Bumped { get; set; }                    // bit; 1 when the batch itself bumps the name (§2.5)
}
```

| Member | Meaning |
|---|---|
| `VersionTag.None` | The empty tag; matches no entry, so a comparison against it always loads. |
| `VersionTagSnapshot` | The tenant-level tags of one tenant as last read by a batch prelude, overlaid with that batch's own bumps; `ReadAtUtc` is the instance clock at the read. Holds no user-level entry. |
| `IVersionTagSnapshots` | A process-wide store bounded by `CacheOptions.TagSnapshots` entries (private `MemoryCache`, least-recently-used eviction); an absent tenant yields an empty snapshot, which is what makes every cache miss on a fresh instance. |
| `UserVersionTagSnapshot` | One user's `PreferencesTag` and `PermissionsTag` as the connect prologue's result set 0 read them (spec 0014 §7.3), overlaid with the batch's own bump of either (§2.5). |
| `IUserVersionTagSnapshots` | A process-wide store keyed `(tenantId, userId)`, bounded by `CacheOptions.PreferencesEntries` entries (private `MemoryCache`, least-recently-used eviction); filled only by the executor after a batch that carried a connect prologue. |
| `VersionTagDependency` | A cached input a batch composed; the executor guards writes and applies `OnMismatch` to reads (§2.6). |
| `IVersionTagRegistry.Resolve` | Maps the union of a batch's declared written tables to the tenant names to bump and the user-level rules that fired. `[Cacheable]` yields `entity:<Name>` and `entities`. |
| `UserVersionTagRule` | One user-level rule: rows written to `Table` bump `Column` for every distinct value of `UserIdColumn`. Attributes yield rules; `core.UserPreferences` and `core.NotificationPreferences` (not entities) have fixed rules. |

### 2.3 Tables

**`core.VersionTags`** — non-temporal; no audit; no sequence; no UDTT; not an entity; absent from
the Queryex schema and the CRUD stack.

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Name` | `nvarchar(128)` | no | `PK_VersionTags` clustered | `settings`, `permissions`, `entities`, `entity:<Name>`, pack names |
| `Tag` | `uniqueidentifier` | no | `DF_VersionTags_Tag NEWID()` | application-generated on bump |

No index beyond the primary key: the prelude scans the one-page table, the guard seeks
`PK_VersionTags` by `Name` (§2.5), and tags are never range-compared. The table is seeded only by
the migrator (§2.8): no `HasData` row and no provisioning step, because only the registry of a
deployment knows the names it needs.

**`core.UserStamps`** belongs to spec 0014 §3.3: its model, migration, columns and `HasData`, the
two user-level tags of §2.1 included.

Tables that carry no tag attribute and bump no tenant-level name: `core.Jobs`, `core.UserStamps`,
`core.VersionTags`, `core.Blobs`, `core.UserPreferences`, `core.NotificationPreferences`,
`core.ScheduleStates`, `core.JobWorkerState`, `core.Notifications`, `core.OutgoingEmails`,
`core.OutgoingEmailAttachments`, `core.CalendarMonths` (the two preference tables bump the
user-level `PreferencesTag` through fixed rules, §2.4).

### 2.4 Declarations the platform and its packs carry

| Entity | Attribute | Effect |
|---|---|---|
| `Settings`, `SettingEntry` | `[BumpsVersionTag("settings")]` | this spec |
| `Role`, `Permission` | `[BumpsVersionTag("permissions")]` | spec 0014 |
| `RoleMembership` | `[BumpsUserVersionTag(Permissions, "UserId")]` | spec 0014 |
| `User` | `[BumpsUserVersionTag(Preferences, "Id")]` | spec 0014 |
| any `[Cacheable]` entity | implied `entity:<Name>` + `entities` | §4 |
| `core.UserPreferences`, `core.NotificationPreferences` | fixed rule → `Preferences`, `UserId` | this spec's registry |

`Settings` declares `settings` only; the bumps of `permissions` and of every `entity:*` name on a
language change are explicit `IDataBatch.BumpVersionTag` calls inside `SettingsService.Save` (§6.3),
so that an ordinary settings edit never sends every user down the cold path.

### 2.5 The statements

The executor of spec 0012 emits four statements from this spec; the contributors below hand it
the text and the parameters. Parameter names use the `@tm_` prefix, which is reserved for the
once-per-batch fixed text and never used by Queryex or by distribution SQL.

**The prelude** — `IDataBatchContributor` at `Order` 50, stage `Prologue`. It contributes the
statement to every tenant batch that carries no connect prologue (a batch composed outside spec
0014's `IGuardedBatchRunner`: a cache loader, a maintenance batch, the migrator); on a caller's
batch the connect prologue's result set 1 is this same statement, and the contributor reads that
result set instead of adding its own. Either way the rows are the first thing the round trip reads
after spec 0012's schema guard.

```sql
-- Prelude (prologue contributor at Order 50; the first statement after spec 0012's schema guard in every tenant batch; on caller batches the connect prologue reads it instead):
SELECT [Name], [Tag] FROM [core].[VersionTags];
```

**The guard** — emitted by the executor right after `BEGIN TRAN`, and after spec 0014's application
lock when the batch takes one (spec 0012 §5.5), in every `Persist` batch on a caller's behalf.
`@tm_expectedTags : VersionTagList` always holds `settings` and, outside a `System` scope (spec 0012
§5.5), `permissions`, with the tags the connect confirmed, plus every tenant-level dependency the
batch declared through `DependsOn`, each with its `ExpectedTag`. It also holds every name the batch
itself bumps, with `Bumped = 1` — known at composition from its written tables and `BumpVersionTag`
calls — and the name of every list the batch read through `FromCache` on a miss (§4.4). A name with no
expectation has a null `Tag`: the guard locks its row and compares nothing.
`@tm_UserId` and `@tm_ExpectedUserPermissionsTag` are the connect prologue's parameters (spec 0014).

- **One row at a time, by a seek on its name alone.** The comparison follows the read. Inside the seek
  it would be a residual predicate, and SQL Server releases the lock of every row such a predicate
  rejects, which here is every row that still matches. No other row is locked.
- **Final lock modes.** A row the batch only reads is read under `REPEATABLEREAD`, which holds its
  shared lock to `COMMIT`: a concurrent bump of it — a role save, a settings save — waits for this
  transaction instead of committing under it, a wait bounded by one round trip and paid by the writers
  of those rows and by any persist whose guard arrives while such a bump is queued behind them. A row
  the batch will bump is read under `XLOCK`, so the bump converts no lock: two writers of one row — two
  role saves, two settings saves, two saves of a cacheable entity — serialise in the guard. The
  second then fails the comparison and recomposes when it expects a tag there: always for a role or
  settings save, and for a cacheable entity when its validators read its own list. An ordinary save
  takes no exclusive lock, so no row serialises a tenant's saves.
- **One order.** The names are taken in binary order (`Latin1_General_100_BIN2`), and every tag row
  before any stamp row, so two batches meet first at the same row.
- **The caller's `UserStamps` row comes last.** It is read under `UPDLOCK` instead when the batch's plan
  writes `core.UserStamps`, itself or through a user-level rule (§2.4). Two self-writes by one user,
  such as two tabs or a preference flush racing an inbox `seen`, then serialise on that row instead of
  deadlocking on the conversion.
- **What the order does not prevent.** Two batches that each write the stamp row of the other's caller,
  or a stamp lock taken before the guard, can still deadlock. The victim (1205) re-runs, and then either
  commits or fails with `50412`.

```sql
-- Guard (after BEGIN TRAN and any application lock in every Persist batch on a caller's behalf; @tm_expectedTags : VersionTagList always holds 'settings', 'permissions' outside a System scope, declared dependencies,
-- the bumped names with Bumped = 1, and the lock-only names with a null Tag). One seek per name in binary order, each under its final lock mode; a null on either side of the comparison is never stale:
DECLARE @tm_guardOrder TABLE ([Name] nvarchar(128) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY, [Tag] uniqueidentifier NULL, [Bumped] bit NOT NULL);
INSERT INTO @tm_guardOrder ([Name], [Tag], [Bumped]) SELECT [Name], [Tag], [Bumped] FROM @tm_expectedTags;
DECLARE @tm_guardName nvarchar(128) = (SELECT MIN([Name]) FROM @tm_guardOrder), @tm_guardExpected uniqueidentifier, @tm_guardBumped bit, @tm_guardTag uniqueidentifier, @tm_guardStale bit = 0;
WHILE @tm_guardName IS NOT NULL
BEGIN
    SELECT @tm_guardExpected = [Tag], @tm_guardBumped = [Bumped] FROM @tm_guardOrder WHERE [Name] = @tm_guardName;
    IF @tm_guardBumped = 1
        SET @tm_guardTag = (SELECT [Tag] FROM [core].[VersionTags] WITH (XLOCK, ROWLOCK, FORCESEEK) WHERE [Name] = @tm_guardName);
    ELSE
        SET @tm_guardTag = (SELECT [Tag] FROM [core].[VersionTags] WITH (REPEATABLEREAD, ROWLOCK, FORCESEEK) WHERE [Name] = @tm_guardName);
    IF @tm_guardExpected <> @tm_guardTag SET @tm_guardStale = 1;
    SET @tm_guardName = (SELECT TOP (1) [Name] FROM @tm_guardOrder WHERE [Name] > @tm_guardName ORDER BY [Name]);
END;
IF @tm_guardStale = 1
   -- UserStamps arm: WITH (UPDLOCK, ROWLOCK) instead when the batch's plan writes core.UserStamps; omitted in a System scope (spec 0012 §5.5). Summed rather than filtered, so the row's lock is held:
   OR (SELECT SUM(IIF(s.[PermissionsTag] = @tm_ExpectedUserPermissionsTag, 0, 1)) FROM [core].[UserStamps] AS s WITH (REPEATABLEREAD, ROWLOCK) WHERE s.[UserId] = @tm_UserId) > 0
    THROW 50412, N'StaleVersionTag', 1;
```

Spec 0014's caller re-check (`THROW 50401`) follows immediately; the business statements follow
that.

**The bump** — `IDataBatchContributor` at `Order` 50, stage `Epilogue`; contributed to every batch whose
`WrittenTables` resolve to at least one name or rule, or that called `BumpVersionTag`. It is the last
statement before `COMMIT`. The tenant-level names move one at a time, in the guard's binary order, so a
batch without the guard takes its locks in the order every guard does. `@tm_tag` is one `Guid` bound from
C# for the whole batch, so the writing instance stamps its own caches without a read-back. `@tm_tagNames
: StringList` holds the distinct tenant-level names (`entities` added whenever any `entity:*` name is
present). Each `@tm_userIds_<Column>` is a batch-local table the epilogue declares and fills by `INSERT …
SELECT DISTINCT … WHERE NOT EXISTS` from every source: the emitter's rows (the rule's `UserIdColumn` read
from both TVPs and from the deleted-children capture of every statement that writes the table), the
capture ahead of a delete (below) and every raw statement's `SqlOptions.UserIds` table.

**Users a key's action reaches.** A delete can change rows of a table with a user-level rule through a
referencing key's `ON DELETE` action. Such a delete selects those rows' users first, under `UPDLOCK` and
`HOLDLOCK`, before its deletes run, so a row inserted meanwhile waits. A save that would need such a
capture is refused at startup (`core.version-tags`).

```sql
-- Bump (executor epilogue, last before COMMIT; @tm_tag one Guid per batch; @tm_tagNames : StringList = declared writes' names + BumpVersionTag(name) calls; 'entities' added when any 'entity:*' name is present):
DECLARE @tm_bumpOrder TABLE ([Name] nvarchar(128) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY);
INSERT INTO @tm_bumpOrder ([Name]) SELECT [Id] FROM @tm_tagNames;
DECLARE @tm_bumpName nvarchar(128) = (SELECT MIN([Name]) FROM @tm_bumpOrder), @tm_bumpCount int = 0;
WHILE @tm_bumpName IS NOT NULL
BEGIN
    UPDATE [core].[VersionTags] SET [Tag] = @tm_tag WHERE [Name] = @tm_bumpName;
    SET @tm_bumpCount += @@ROWCOUNT;
    SET @tm_bumpName = (SELECT TOP (1) [Name] FROM @tm_bumpOrder WHERE [Name] > @tm_bumpName ORDER BY [Name]);
END;
IF @tm_bumpCount <> (SELECT COUNT(*) FROM @tm_bumpOrder) THROW 50422, N'VersionTag.Missing', 1;   -- a registered name absent from the table is never silent; metered tellma.versiontags.missing
-- Only when a user-level rule fired; one statement per column named. @tm_userIds_<Column> : a batch-local id table the epilogue fills by UNION from every source:
-- the emitter's rows (the rule's UserIdColumn read from the TVPs) and every raw statement's SqlOptions.UserIds.
UPDATE u SET u.[PermissionsTag] = @tm_tag FROM [core].[UserStamps] AS u JOIN @tm_userIds_Permissions AS i ON i.[Id] = u.[UserId];
UPDATE u SET u.[PreferencesTag] = @tm_tag FROM [core].[UserStamps] AS u JOIN @tm_userIds_Preferences AS i ON i.[Id] = u.[UserId];
-- Only when a user-level rule fired, one arm per column named: the affected users, which the epilogue contributor reads to address the user events.
SELECT N'Permissions' AS [Column], [Id] FROM @tm_userIds_Permissions UNION ALL SELECT N'Preferences', [Id] FROM @tm_userIds_Preferences;
```

The declaration the epilogue emits ahead of the fill: `DECLARE @tm_userIds_Permissions TABLE ([Id]
int NOT NULL PRIMARY KEY);` (and the `Preferences` twin), so the join never multiplies rows.

**Rules the executor honours.**

- **Ordering is load-bearing.** Every cold load in a batch (settings, spec 0014's permission rows
  and profile, cacheable lists) is emitted after the prelude and stamped with the tag the prelude
  returned. A bump landing between the tag read and the rows makes the rows newer than their stamp,
  which the next prelude detects and reloads (convergent); the reverse order would stamp stale
  rows fresh until the next bump (stale forever).
- **The bump takes an exclusive lock** on each touched `VersionTags` row until commit; two
  concurrent saves of one cacheable table serialize on that row only for the trailing statements,
  never across business statements (there is no client I/O inside a batch) — unless the batches carry
  the guard, whose exclusive lock serialises them from the guard onward.
- **`UPDATE` only; a missing row never fails silently.** `THROW 50422 VersionTag.Missing` is a
  deployment defect, not a user error: spec 0012 §6.3 maps it to a 500, and it is metered. A name
  absent from the *prelude* (`VersionTagSnapshot.Has(name) = false`) marks the cache kind behind it
  uncacheable on that instance: every request loads, `cache.outcome = uncached`, one
  `VersionTagRowMissing` Warning per name per process. On reads a missing row costs performance,
  never correctness; a write that bumps it fails with that 500 until `migrate` seeds the row. There
  is no self-healing insert on the write path.
- **The post-batch snapshots need no read-back:** the executor overlays the bumped tenant names
  with `@tm_tag` on the prelude's rows and calls `IVersionTagSnapshots.Replace` with tenant entries
  only; `BatchOutcome.VersionTags` is that snapshot. On a batch that carried a connect prologue it
  builds the `UserVersionTagSnapshot` from the prologue's result set 0 (`PreferencesTag`,
  `UserPermissionsTag`; spec 0014 §7.3), overlays `@tm_tag` on whichever column a user-level rule
  bumped for the caller, and calls `IUserVersionTagSnapshots.Replace`;
  `BatchOutcome.UserVersionTags` is that snapshot, null on a batch without the caller's connect
  prologue (a `Maintenance` batch, a `System` scope's batch, an `EvaluateFor` load of spec 0014
  §5.1). The response header (§2.7) carries post-bump values from both.
- **Out-of-band writes** (a DBA script, a distribution's own `SqlConnection`) are documented for
  operators: run the wholesale bump of §2.8 afterwards, or the admin action
  `settings/refresh-caches` (§6.4).

**The bump publishes `cache.changed`.** After the commit, the epilogue contributor calls spec
0021's `IClientEventPublisher.Publish(batch, ClientEvent("cache.changed", userIds, payload))`, so an
open client refreshes without waiting for its next response header (spec 0025 §4.4). The table
below is the whole rule. User events are addressed from the bump's last result set, one event per
user and column. The publisher's null default (spec 0021) publishes nothing.

| Bumped | Recipients (`userIds`) | Payload |
|---|---|---|
| `settings` | the tenant group (`[]`) | `{ tag: "settings", value: <wire> }` |
| `entity:<Name>` | the tenant group | `{ tag: "entity:<Name>", value: <wire> }` |
| `permissions` | the tenant group | `{ tag: "permissions" }`, no value: the client's tag is per user (§2.7) |
| a user's `PermissionsTag` | that user | `{ tag: "permissions", value: <that user's composite wire tag, §2.7> }` |
| a user's `PreferencesTag` | that user | `{ tag: "preferences", value: <wire> }` |
| `entities`, pack names | — | nothing |

A commit that only the commit probe proved (spec 0012 §6.5) lost the result set that names the users.
The events of the tenant-level names are then unchanged, and each bumped user-level column sends its tag
name to the tenant group, with no value.

**Example —** an administrator adds Omar to the Accountants role. The membership save bumps
Omar's `PermissionsTag`, and only Omar's tabs receive `{ tag: "permissions", value: <composite> }`;
a tab that already holds that value skips the refresh.

### 2.6 Dependencies and mismatch policies

A batch that composed cached inputs declares them through `IDataBatch.DependsOn`. After a
`Read` or `Validate` batch the executor compares the prelude's tags with each expectation and
applies the declared policy; on a `Persist` batch every declared tenant-level name also enters the
guard, as `settings` always does (§2.5).

| Dependency | Declared by | Policy | Behaviour |
|---|---|---|---|
| `permissions` and the user's `PermissionsTag` | spec 0014's connect prologue (always) | `Rerun` | The result is discarded, the permissions cache refreshes, and the batch re-runs **once** (spec 0014's `IGuardedBatchRunner`); a second mismatch surfaces as `StaleContextException` (§2.9) (503, `Retry-After: 1`) and is metered `stale.phase = exhausted`. Rows never reach a caller from a run whose permissions moved. |
| `settings` on a `Read` batch | every caller batch (a `TenantSettings` is always in use) | `Refresh` | The result is served — physical columns never disappear, so a query compiled under the old shape still executes; the fresh settings ride the same round trip (§5.7) and warm the cache, and the response carries the new tag. |
| `settings` on a `Validate` or `Persist` batch | every caller batch | `Rerun` | The connect prologue reports `SettingsStale` and fails its guard; the fresh settings ride the failed round trip, the runner applies them and re-runs this spec's initializer (§9.3), and the batch is recomposed once. A validator never decides under a setting that changed under it. |
| `PreferencesTag` | spec 0014's profile cache | `Refresh` | As settings. |
| `entity:<Name>` | `FromCache<TEntity>` served from the cache, on a `Read` batch | `Refresh` | The cached list is invalidated and the next read loads it. |
| `entity:<Name>` | `FromCache<TEntity>` served from the cache, on a `Validate` batch; re-declared by spec 0015's persist batch through `DependsOn` | `Rerun` | A validator never accepts a row from a list that changed under it. |

`FromCache` on a miss declares nothing, because its rows are the batch's own read (§4.4).

The write guard leaves no window on the rows it holds: a bump of any expected name, tenant-level
or user-level, that would commit after the guard read waits for this transaction. What remains
is an input the batch used without declaring, which the two always-present names rule out; a
cached list read through `ICacheableEntities.GetAsync` in service code is undeclared unless the
service names it with `DependsOn`.

### 2.7 Wire form, format version, and the response header

Every client-facing shape behind a tag carries a `FormatVersion` constant (initially `1`):
`TenantSettingsForClient.FormatVersion`, `CachedEntitySet.FormatVersion` (the list shape), and spec
0016's `MeResult.FormatVersion`, the `me` payload that the `preferences` and `permissions` tags
cover. The wire form of a tag is `VersionTag.ToWire(formatVersion)` = `"{FormatVersion}.{Value:N}"`;
the browser stores DTOs keyed by that string and refetches when it changes for any reason. The
database never stores a format version; the in-process cache dies with the process and needs none.

Every authenticated response carries `Tellma-Version-Tags: settings=<wire>, permissions=<wire>,
preferences=<wire>, entities=<wire>`, which spec 0016 writes under its `TellmaHeaders.VersionTags`:

- **`settings` and `entities`** from `BatchOutcome.VersionTags`.
- **`preferences`** from `BatchOutcome.UserVersionTags.Preferences`, in wire form under
  `MeResult.FormatVersion`.
- **`permissions`** as the composite `"{MeResult.FormatVersion}.{tenant permissions:N}{user
  PermissionsTag:N}"`, so a membership edit reaches the member's browser.
- **No caller prologue.** A response whose last batch has a null `BatchOutcome.UserVersionTags`
  (§2.5) omits `preferences` and `permissions`.

`entity:*` tags are deliberately absent from the header, because their count is unbounded. A
changed `entities` composite makes the client call spec 0025's `client/sync`, which names the
lists whose tag moved. The same four wire tags travel in spec 0016's `MeResult.Tags`. They double as a coarse activity
signal — the tenant `permissions` tag changes whenever any role changes — which is accepted and is
never to be replaced by a counter.

**The discipline is enforced by a test, not remembered:** `Tellma.Core.Tests` holds a checked-in
snapshot of each DTO's serialized property tree (names and JSON kinds, from the source-generated
contract) paired with its `FormatVersion`; a change to the shape without a bump fails the build.

### 2.8 The migrator seed and wholesale bump

The migrator runs two statements per tenant database, with `@names : StringList` from
`IVersionTagRegistry.Names`:

- **The seed insert** on every `migrate`.
- **The wholesale `UPDATE`** only when that run applied at least one migration or provisioning
  step to that database. Migrations (`HasData`, `migrationBuilder.Sql`, reference-data steps
  outside the pipeline) are the one write path that legitimately bypasses the executor, so every
  tag moves after every run that changed the database. A run that changes nothing costs browsers
  no refetch.

```sql
-- Migrator, every run per tenant database (@names : StringList from IVersionTagRegistry.Names). This is the only seed of core.VersionTags:
INSERT INTO [core].[VersionTags] ([Name], [Tag]) SELECT n.[Id], NEWID() FROM @names AS n
 WHERE NOT EXISTS (SELECT 1 FROM [core].[VersionTags] AS t WHERE t.[Name] = n.[Id]);
-- Only after a run that applied a migration or a provisioning step to this database:
UPDATE [core].[VersionTags] SET [Tag] = NEWID();
```

A distribution that deploys a new `[Cacheable]` entity or a new pack name therefore gets its row
on the next `migrate`; an instance running the new code against a database not yet migrated sees
`Has(name) = false` and runs uncacheable for that kind until then (§2.5).

### 2.9 Error numbers and exceptions

| Number | Code | Raised by | Surfaces as |
|---|---|---|---|
| `50412` | `StaleVersionTag` | the guard | spec 0014's runner re-connects cold and recomposes once, then `StaleContextException` (503, `stale-context`, `Retry-After: 1`) |
| `50422` | `VersionTag.Missing` | the bump | a 500 (spec 0012 §6.3): a deployment defect; metered |

`StaleContextException` is this spec's member of spec 0015's closed exception set (§14.1 of that
spec maps it at 503):

```csharp
// Tellma.Core.Abstractions.Errors
public sealed class StaleContextException(IReadOnlyList<VersionTagDependency> Dependencies)
    : TellmaException;                                  // 503 stale-context
```

`Dependencies` holds the dependencies the prologue reported stale; it is empty after a `50412`,
whose `THROW` names none. `TenantDatabaseMismatchException` (§5.7) is internal to `Tellma.Core` and
surfaces as a 500.

### 2.10 Round trips

The numbers spec 0015 must meet, for a warm instance: read 1; create 1; update 2; +1 on a cold or
stale path (the cold settings load, the cold connect, a `Rerun`); +2 when the in-transaction guard
fires (a cold re-connect and the recomposed persist; §2.9); a request that needs no other
statement still executes the prelude (or the connect prologue that absorbs it) alone — one page
read is the price of cross-instance freshness without a bus. No tag or setting is ever read in a
round trip of its own on a warm path.

## 3. The versioned cache

### 3.1 Contracts

```csharp
// Tellma.Core.Abstractions.Caching
public enum CacheOutcome { Hit, Miss, Stale, Oversized, Uncached }

public sealed record CacheResult<TValue>(TValue? Value, VersionTag Tag, CacheOutcome Outcome);   // Value null only when Outcome = Oversized (§4.4)

public sealed class CacheOptions                        // Tellma:Cache; validated by core.options (spec 0011 §2.3)
{
    public int SettingsEntries { get; set; } = 10000;
    public int PreferencesEntries { get; set; } = 50000;
    public int PermissionsEntries { get; set; } = 50000;
    public long EntityRows { get; set; } = 2000000;
    public int EntityMaxRowsDefault { get; set; } = 1000;
    public int EntityMaxRowsCeiling { get; set; } = 10000;
    public int TagSnapshots { get; set; } = 10000;
}

// Tellma.Core.Caching (runtime base: the singleton store of one kind — a private bounded MemoryCache, single-flight loads, meters — behind a scoped façade)
public sealed class CacheLoad<TValue>                   // what a loader returns: a value, or an oversized list without one
{
    public TValue? Value { get; }                       // null when IsOversized
    public VersionTag Tag { get; }                      // the tag the load's own prelude read
    public bool IsOversized { get; }
}

public static class CacheLoad
{
    public static CacheLoad<TValue> Loaded<TValue>(TValue value, VersionTag tag);
    public static CacheLoad<TValue> Oversized<TValue>(VersionTag tag);
}

public abstract class VersionedCache<TKey, TValue>
{
    protected VersionedCache(string kind, long sizeLimit, IMeterFactory meters);
    public Task<CacheResult<TValue>> GetAsync(TKey key, VersionTag currentTag, ITenantDatabase database, CancellationToken cancellationToken = default);
    public TValue? Peek(TKey key, VersionTag currentTag);   // the entry when present and its tag matches; never loads
    public TValue? Peek(TKey key, Func<TValue, bool> isCurrent);   // the entry when present and isCurrent accepts it; never loads
    public void Set(TKey key, TValue value, VersionTag tag, bool aged = false);
    public void Remove(TKey key);
    protected virtual Task<CacheLoad<TValue>> LoadAsync(TKey key, ITenantDatabase database, CancellationToken cancellationToken);   // one Read batch on the handle; tag from its prelude; the base throws NotSupportedException
    protected virtual long SizeOf(TValue value);        // in the kind's unit, for a load and for Set alike; the base returns 1
    public void Dispose();
}
```

| Member | Meaning |
|---|---|
| `GetAsync` | Returns the entry when `entry.Tag == currentTag` (`Hit`); otherwise loads through `LoadAsync` on `database` — the caller's scoped handle, spec 0012's `ITenantDatabase`, because the store is a singleton and holds no scope — stores, and returns `Miss` (no entry) or `Stale` (an entry with another tag). `currentTag = VersionTag.None` always loads and, because the prelude of the load's own batch supplies the tag, the stored entry is stamped correctly even on a fresh instance. Returns `Uncached` — value loaded, nothing stored — when the tag `LoadAsync` returned is `VersionTag.None`: the load's own prelude found no `core.VersionTags` row for the kind's name (§2.5). Returns `Oversized` — no value, nothing stored — when the `entities` kind's probe overflows (§4.4). |
| `Peek` | The entry when present and its tag equals `currentTag`; otherwise `null`. Never loads: what `ITenantSettingsCache.Peek` and `ICacheableEntities.Peek` read through. Each call of either overload counts one `tellma.cache.requests` (`hit`, `miss` or `stale`). |
| `Peek(key, isCurrent)` | For a kind whose validity is not one tag. The `permissions` kind stores its entries under `VersionTag.None` and peeks with both tags: `access => access.Tag == permissions && access.UserTag == userPermissionsTag` (spec 0014 §6.2). |
| `Set` | Stores a value under the tag it is valid for: a save's new state under the batch's post-bump tag, so the writing instance is warm without a reload; spec 0014's prologue rows: a `preferences` entry under the `PreferencesTag` that prologue read, a `permissions` entry under `VersionTag.None`. `aged = true` meters the entry it replaces with `cache.reason = age` instead of `replaced`: spec 0014's rebuild after `PermissionsMaxAge`. |
| `Remove` | Drops one entry when present; metered `cache.reason = removed`. Spec 0014's `Invalidate` and a refusing prologue. |
| `LoadAsync` | The loader of a kind that loads on a miss (`settings`, `entities`): exactly one `Read` batch created on the handle it was passed (`database.CreateBatch(Read)`), carrying no connect prologue, returning `Loaded` with the value and the tag that batch's prelude returned, or `Oversized` with the tag alone (§4.4). The kinds whose rows ride spec 0014's connect prologue (`permissions`, `preferences`) read through `Peek`, are fed by `Set`, never call `GetAsync`, and leave the base. |

### 3.2 Behaviour

- **Private `MemoryCache` per kind**, never the DI `IMemoryCache`: `SizeLimit` in the kind's own
  unit, `TrackStatistics = true`, entries `(Tag, Value)`. Compaction is the runtime's
  (priority, then least recently used), so idle tenants age out first.
- **Single flight.** One loader runs per key and current tag, under any number of concurrent callers. A
  caller that knows a newer tag never joins a load that began under an older one. A faulted load is
  forgotten before its exception propagates, so the next caller retries. A cancelled one stores nothing
  and does not fail the callers that joined it, which load again.
- **No age limit.** The tag is the only invalidation channel. Settings and preferences are
  written only through the pipeline; a write that bypasses the executor — a script against a
  reference table — is repaired by `settings/refresh-caches` (§6.4) or the migrator's wholesale
  bump (§2.8), and a server-side reload would not move the tag the SPA caches on anyway.
  Permissions alone carry a backstop, spec 0014's `PermissionsMaxAge`, applied by the connect
  prologue rather than by the store.
- **Every key begins with the tenant id** because user ids are per-tenant integers and one subject
  belongs to several tenants.
- **Scoped façades, singleton stores.** `ITenantSettingsCache` and `ICacheableEntities` are
  scoped: each holds the scope's `ITenantDatabase` and its view of `IVersionTagSnapshots` and
  passes the handle to its store, the process-wide `VersionedCache`; a singleton never sees the
  ambient request context (spec 0011), so the store takes the handle as an argument.
- **Instances are shared and immutable.** A cached value is handed to every caller by reference;
  mutating one is a bug the value types prevent (`TenantSettings`, `CachedEntitySet`, spec 0014's
  `UserProfile` and `UserAccess` are immutable records with read-only collections;
  `UserAccess.ValidatedAt` alone advances in place, spec 0014 §6.4).

| Kind | Key | Value | Size unit / limit | Owner of the value |
|---|---|---|---|---|
| `settings` | `(TenantId)` | `TenantSettings` + the pre-serialized `TenantSettingsForClient` bytes, one entry | entries / `SettingsEntries` | this spec |
| `preferences` | `(TenantId, UserId)` | `UserProfile` | entries / `PreferencesEntries` | spec 0014 |
| `permissions` | `(TenantId, UserId)` | `UserAccess`, stored under `VersionTag.None`; valid when both `permissions` and `PermissionsTag` match, read through `Peek(key, isCurrent)` | entries / `PermissionsEntries` | spec 0014 |
| `entities` | `(TenantId, EntityName, MultilingualShape)` | `CachedEntitySet<TEntity>` | rows / `EntityRows` | §4 |

The shape is in the `entities` key because it decides which slots of a multilingual group a list's rows
carry (§7.4), so a list read under one shape is never served under another.

Spec 0014's connect cache, keyed `(TenantId, Subject)`, is not a `VersionedCache` kind: it holds
the last `ConnectedUser` whose premises the prologue re-validates on every request. Limits come
from `Tellma:Cache`; a distribution changes a number in configuration, never in code.

## 4. Cacheable entities

### 4.1 Declaration

A distribution marks an entity cacheable with one attribute, `[Cacheable(MaxRows)]` (§2.2); an
unspecified `MaxRows` (`0`) resolves at startup to `CacheOptions.EntityMaxRowsDefault`
(1,000 unless configured), so the limit is a number of configuration, never of code. What
qualifies: small, read-mostly reference data read by pickers on most screens — countries,
currencies, units. Users, roles and anything with row-level security are not cacheable; their
display names reach the client through the details page's related-entity projection. Calendar
month names are resources, not entities.

What the declaration produces, with no further code:

1. **Tags.** `entity:<Name>` — the entity's name, spec 0012's `EntityMetadata.Name`
   (`entity:gl.Center`) — is registered with `IVersionTagRegistry` and seeded by the migrator;
   writes to the table bump it and the composite `entities`.
2. **Securable.** Spec 0015's `StackSecurableContributor` registers the entity's `Read`
   securable with `FilterRoot = null`: a cached list is shared by every reader, so a row-level
   filter on it could only be silently ignored. A caller must still hold `Read` on the resource.
3. **Projection.** Spec 0015 projects
   `EntityService<TEntity, TKey>.GetAllCachedAsync(DetailsRequest)` and spec 0016 the route
   `{resource-segment}/all` (body `AllRequest(Include)`); the unfiltered `Read` is the
   only permission either checks.
4. **Server cache.** `ICacheableEntities.GetAsync<TEntity>()` in service code, or
   `IDataBatch.FromCache<TEntity>()` when the consumer is already composing a round trip
   (validation context, an import's natural-key resolution).

### 4.2 Startup checks

Reported into the realised gate: the entity is top-level (`TopLevelEntity<int>`; the key type is
`int` because `CachedEntitySet.ById` is keyed by `int`); it declares no child collection; the
resolved `MaxRows` (§4.1) is between 1 and `EntityMaxRowsCeiling` (10,000) — a "cacheable" type
above that is a configuration bug; and spec 0014's registry answers
`Find(resource, "Read").FilterRoot == null`.

### 4.3 Contracts

```csharp
// Tellma.Core.Abstractions.Caching
public sealed record CachedEntitySet<TEntity>(
    VersionTag Tag, DateTimeOffset LoadedAt, IReadOnlyList<TEntity> Items,
    IReadOnlyDictionary<int, TEntity> ById)
{
    public const int FormatVersion = 2;                 // the list shape's wire format version
}

public interface ICacheableEntities                    // scoped façade over the singleton CacheableEntityStore (§3.2)
{
    Task<CacheResult<CachedEntitySet<TEntity>>> GetAsync<TEntity>();
    CachedEntitySet<TEntity>? Peek<TEntity>();
    Task<IReadOnlyDictionary<string, string>> GetWireTagsAsync();   // entity name -> wire tag (settings/entity-tags)
}
```

| Member | Meaning |
|---|---|
| `GetAsync` | The `entities` kind's `GetAsync` under the snapshot's `entity:<Name>` tag; a miss runs one `Read` batch carrying the probe of §4.4; `Oversized` with a null `Value` when the probe overflows. |
| `Peek` | The current entry when present and its tag matches the snapshot; otherwise `null`. Never loads. |
| `GetWireTagsAsync` | For every `[Cacheable]` entity of the composition, `entity:<Name>` from the current snapshot as `ToWire(CachedEntitySet.FormatVersion)`; a name absent from the snapshot yields `VersionTag.None.ToWire(...)`, which never matches a client's stored value. Served by `settings/entity-tags` (§6.2) and spec 0025's `client/sync`. |

`Items` are in key order and include inactive rows (consumers filter); `ById` is the same rows by
`Id`.

### 4.4 Loading

The load is a capped probe: one `IDataBatch.Query<TEntity>` with `Select` = every scalar property
of the entity (no navigations), no `Filter`, `OrderBy = "Id"`, `Take = MaxRows + 1`, emitted after
the prelude. `FromCache<TEntity>` checks the cache first and appends the probe only on a miss; the
result populates the cache before the consumer's `BatchResult` resolves, so a cold lookup costs no
round trip of its own.

- **On a hit** it declares `VersionTagDependency(entity:<Name>, tag, Rerun)` on a `Validate` or
  `Persist` batch, and `Refresh` on a `Read` batch (§2.6).
- **On a miss** it declares no dependency, because no cached list stood in for the batch's own rows. A
  `Persist` batch's guard still locks the `entity:<Name>` row to the commit, comparing nothing (§2.5),
  so a concurrent write of the table waits for it.
- **After a write to the entity's table** in the same batch it is refused: the probe would read the
  batch's own uncommitted rows, and a hit would not show them.

**Overflow.** `MaxRows + 1` rows coming back is a signal, not a list: the rows are discarded,
nothing is cached, and `ICacheableEntities.GetAsync` and `FromCache` report `Outcome = Oversized`
with a null `Value`. The consumer re-reads the table through an ordinary query — spec 0015's
`GetAllCachedAsync` through one `Query<TEntity>` round trip (spec 0015 §5.5), a validator through
its loader (spec 0015 §7.2) — metered `cache.outcome = oversized`, with
`CacheableEntityOverflow(entity, rows, maxRows)` logged once per type per process. The table keeps
working uncached until an operator raises `MaxRows` or removes the attribute.

## 5. Tenant settings

### 5.1 Two tables, one criterion

`core.Settings` holds exactly one row of typed columns for the settings **the platform itself reads
to build every request's context**: the tenant-id guard, the tenant's multilingual display name,
the content languages, the calendars, the tenant time zone, and the tenant's default formats
(region and digits). It is closed to packs and distributions: the entity `Settings` is sealed.
`core.SettingEntries` holds one row per *set* key for **every other
setting**, declared in code as `SettingKey<T>` fields with a default, a category and a visibility; a
row exists only when the value departs from the default. The criterion is "read by the platform on
the request path" versus "read by a feature": the first set is validated against the platform's
catalogues (language membership, calendar registry, the zone set of §7.7) — logic a key-value store
cannot express — and the second is open and validated against each key's declared type. Packs
cannot add columns to a Core-owned entity in any case (a leaf inherits from one base, and several
packs cannot all be that base), so pack settings are entries by construction.

Both entities carry `TopLevelEntity` (the four audit columns, `ModifiedAt` as the concurrency
token), `[Temporal]`, `[TableType]`, and `[BumpsVersionTag("settings")]`. There is no special
persistence path: the settings save hydrates, merges, validates and persists through spec 0012's
emitter like any entity, which is what makes audit stamping, the concurrency check, the history
row and the tag bump automatic. Neither is contributed as a stack; both are mapped leaves and
therefore roots of the Queryex schema under their entity names (`core.Settings`,
`core.SettingEntry`). No securable reads them, so the evaluator denies a query or a path into them;
they have no endpoint of their own beyond `SettingsService`.

### 5.2 Tables

**`core.Settings`** — single row; `[Temporal]` → `core.SettingsHistory`; UDTT `SettingsList`
(period columns excluded by derivation); carries `TopLevelEntity`; `[Multilingual]` on `Name1`.

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Id` | `int` | no | `PK_Settings`; `CK_Settings_Id CHECK ([Id] > 0)`; `CK_Settings_SingleRow CHECK ([Id] = 1)` | the sequence `core.sq_Settings` that spec 0012's convention emits for every keyed table exists and is never consumed: the single row is a `HasData` placeholder completed by provisioning (§5.7) |
| `TenantId` | `int` | no | | routing guard, never a filter; `0` = unprovisioned placeholder |
| `Name1` | `nvarchar(255)` | no | | tenant display name, primary language |
| `Name2` | `nvarchar(255)` | yes | | |
| `Name3` | `nvarchar(255)` | yes | | |
| `PrimaryLanguage` | `varchar(35)` | no | | BCP 47 language tag ∈ the distribution's declared languages |
| `SecondaryLanguage` | `varchar(35)` | yes | `CK_Settings_Languages` | distinct from primary |
| `TertiaryLanguage` | `varchar(35)` | yes | `CK_Settings_Languages` | requires secondary; distinct |
| `PrimaryCalendar` | `varchar(16)` | no | `DF_Settings_PrimaryCalendar 'gc'` | ∈ the calendar registry |
| `SecondaryCalendar` | `varchar(16)` | yes | `CK_Settings_Calendars` | ≠ primary |
| `TimeZone` | `varchar(64)` | no | | a `core.TimeZone` id (§7.7) |
| `Region` | `varchar(2)` | yes | | ISO 3166-1 alpha-2, upper case; null = each language's distribution default (§7.2) |
| `Digits` | `varchar(8)` | yes | | `DigitStyle` (`Latin`, `Native`); null = the region's default |
| `CreatedAt` | `datetimeoffset(7)` | no | | server-owned |
| `CreatedById` | `int` | no | `FK_Settings_CreatedById → core.Users` | server-owned |
| `ModifiedAt` | `datetimeoffset(7)` | no | | concurrency token |
| `ModifiedById` | `int` | no | `FK_Settings_ModifiedById → core.Users` | server-owned |
| `ValidFrom` / `ValidTo` | `datetime2(7)` | no | `PERIOD FOR SYSTEM_TIME` | shadow |

```sql
CONSTRAINT [CK_Settings_Languages] CHECK (
    ([SecondaryLanguage] IS NULL OR [SecondaryLanguage] <> [PrimaryLanguage]) AND
    ([TertiaryLanguage] IS NULL OR ([SecondaryLanguage] IS NOT NULL
        AND [TertiaryLanguage] <> [PrimaryLanguage] AND [TertiaryLanguage] <> [SecondaryLanguage]))),
CONSTRAINT [CK_Settings_Calendars] CHECK ([SecondaryCalendar] IS NULL OR [SecondaryCalendar] <> [PrimaryCalendar])
-- WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [core].[SettingsHistory])); no index beyond the PK.
```

The three language columns carry `[ValueSet(CoreValueSets.Language)]`, the two calendar columns
`core.Calendar`, `TimeZone` `core.TimeZone` and `Region` `core.Region` (§7.7), so every surface
labels them alike.

`HasData` (reserved band): `Id = 1`, `TenantId = 0`, `Name1 = N''`, `PrimaryLanguage = 'en'`,
`PrimaryCalendar = 'gc'`, `TimeZone = 'UTC'`, audit columns = the system user (`1`) at the
migration's fixed timestamp.

**`core.SettingEntries`** — `[Temporal]` → `core.SettingEntriesHistory`; UDTT `SettingEntriesList`;
sequence `core.sq_SettingEntries`; carries `TopLevelEntity`.

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Id` | `int` | no | `PK_SettingEntries`, `CK_SettingEntries_Id CHECK ([Id] > 0)`, sequence `core.sq_SettingEntries` | |
| `Key` | `nvarchar(128)` | no | `UX_SettingEntries_Key` | `gl.posting.autoNumberOnPost`; `[Unique]` |
| `Value` | `nvarchar(max)` | no | | one JSON value; `[JsonColumn]` |
| `CreatedAt` | `datetimeoffset(7)` | no | | server-owned |
| `CreatedById` | `int` | no | `FK_SettingEntries_CreatedById → core.Users` | server-owned |
| `ModifiedAt` | `datetimeoffset(7)` | no | | concurrency token |
| `ModifiedById` | `int` | no | `FK_SettingEntries_ModifiedById → core.Users` | server-owned |
| `ValidFrom` / `ValidTo` | `datetime2(7)` | no | `PERIOD FOR SYSTEM_TIME` | shadow |

### 5.3 Setting keys

```csharp
// Tellma.Core.Abstractions.Settings
public enum SettingVisibility { Server, Client, Secret }   // Secret: server-only, protected at rest, never returned once stored

public enum MultilingualShape { Primary = 1, PrimaryAndSecondary = 2, All = 3 }   // the Queryex schema key

public abstract record SettingKey
{
    public string Name { get; }                         // dotted camelCase, ≥ 2 segments, ≤ 128 chars ("gl.posting.autoNumberOnPost")
    public string Category { get; }                     // default: first segment; securables core.Settings.<Category> × Read | Save
    public string? Group { get; }                       // the card inside the category; null: derived from Name (below)
    public SettingVisibility Visibility { get; }
    public Type ValueType { get; }
    public Type? References { get; }                    // the top-level entity an id value points at; no foreign key
    public JsonElement DefaultJson { get; }
    public string LabelKey { get; }                     // "Setting_" + Name with '.' -> '_'
}

public sealed record SettingKey<T> : SettingKey         // declared once as a static field; registered through FeatureContribution.SettingKeys(typeof(Holder))
{
    public SettingKey(
        string name, T defaultValue, string? category = null, string? group = null,
        SettingVisibility visibility = SettingVisibility.Server,
        Func<T, string?>? validate = null, JsonTypeInfo<T>? typeInfo = null, Type? references = null);
    public T DefaultValue { get; }
    public Func<T, string?>? Validate { get; }
}

public interface ISettingKeyRegistry
{
    IReadOnlyList<SettingKey> Keys { get; }
    SettingKey? Find(string name);
    IReadOnlyList<SettingCategoryDescriptor> Categories { get; }   // general first, then by first appearance in Keys
    IReadOnlyList<SettingKeyDescriptor> Describe();                // one per key, in Keys order; emitted as settingKeys (§1.2)
}

public enum SettingValueType { Boolean, Int32, Int64, Decimal, String, Date, Time, Guid, Enum, Json }

public sealed record SettingKeyDescriptor(          // a key as the settings page needs it; written into the client metadata (§1.2)
    string Name, string Category,
    string? Group,                                  // the key's Group, else derived from Name by the group rule below
    SettingVisibility Visibility,
    SettingValueType ValueType,                     // a scalar; Enum with EnumType and EnumValues; Json for a key with its own JsonTypeInfo<T>
    bool IsNullable, bool IsArray,                  // the admitted forms
    string? EnumType, IReadOnlyList<string>? EnumValues,
    string? References,                             // the referenced entity's name
    JsonElement DefaultJson,
    string LabelKey,                                // Setting_<key with '.' -> '_'>
    string? DescriptionKey);                        // Setting_<…>_Description, only when a neutral Strings resource of the composition declares it (§10.1)

public sealed record SettingCategoryDescriptor(     // one category of the settings page
    string Name,
    string Resource,                                // core.Settings.General for general, else core.Settings.<Name> (§5.5)
    int Order,                                      // the tab order
    string LabelKey);                               // SettingCategory_<Name>
```

Illustration (the whole distribution-side cost of two settings, as two public static fields of a
holder type `GlSettings`):

```csharp
public static readonly SettingKey<bool> AutoNumberOnPost = new("gl.posting.autoNumberOnPost", true, visibility: SettingVisibility.Client);
public static readonly SettingKey<int?> DefaultCenterId = new("gl.posting.defaultCenterId", null, references: typeof(Center));
```

registered once in the feature's contribution as `contribution.SettingKeys(typeof(GlSettings))`.
The registry collects every public static field of type `SettingKey<T>` on each registered type,
in declaration order.

| Rule | Enforced |
|---|---|
| Name grammar `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$`, ≤ 128 characters | startup gate |
| Uniqueness across the composition (ordinal) | startup gate |
| `T` ∈ `bool`, `int`, `long`, `decimal`, `string`, `DateOnly`, `TimeOnly`, `Guid`, enums (as strings), their nullable forms and their `ImmutableArray<>` forms — or the key supplies a `JsonTypeInfo<T>` from the declaring package's own source-generated context (the platform's context cannot know a pack's record type). Values use spec 0016 §3.2's scalar encodings: a `long` or `decimal` is a JSON string, and a number is accepted on input | startup gate |
| A nullable `T` defaults to `null` | startup gate |
| A `Secret` key defaults to `null`, so no secret default reaches the emit (§1.2) | startup gate |
| `Category` is a single grammar segment; `general` (ordinal-ignore-case) shares the typed row's securables `core.Settings.General` | startup gate |
| A key's group is its `group` argument, else its name's segments between the first and the last, less a leading segment equal to its category: `gl.posting.autoNumberOnPost` → `posting`; `acme.invoicing.prefix` in category `invoicing` → none; `gl.defaultCenterId` → none, and `posting` with `group: "posting"`. A group lives inside its category, so one group name in two categories is two cards | derived |
| A stated group matches `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$`, ≤ 64 characters | startup gate |
| `References` names a stack entity of spec 0015's `IStackRegistry` (a base resolves to its leaf through spec 0012's `IEntityMetadataProvider.Get`, so `typeof(Center)` stands for a distribution's leaf) keyed by `int`, and `T` ∈ `int`, `int?`, `ImmutableArray<int>`; the value is never checked against the target table, so a deleted target leaves an id the editor shows bare | startup gate; documented |
| `Secret` and `References` are exclusive | startup gate |
| A `Secret` key's row holds, as a JSON string, the Data Protection ciphertext of its JSON (`IDataProtectionProvider.CreateProtector("Tellma.Core.Settings.Secret", <the tenant id's invariant decimal string>)`), written by `save` (§6.3) and unprotected on the first `Get<T>` — never on load, so the migrator and a process without the key ring never touch it; a value that fails to unprotect is treated as the default, logged `SettingsSecretUnreadable(key)` Critical and metered `tellma.settings.entries.invalid`, which is what a clone, or a restore under another tenant id, key ring or application name (spec 0011), yields; the history table holds ciphertext only. `TenantSettingsStore` takes `IDataProtectionProvider?`: a host without one reads every `Secret` key as its default with the same event, and a host whose job handlers read `Secret` keys registers Data Protection with the web host's application name and key ring (spec 0011) | `save`; `Get<T>` |
| `Validate` returns a dotted PascalCase validation code or `null` | documented; a thrown exception in the delegate is a 500 |
| A stored value that fails to parse as `T` or fails `Validate` is treated as the default, logged `SettingsEntryInvalid(key)` and metered `tellma.settings.entries.invalid`; an undeclared key in the table is `SettingsEntryUndeclared(key)` (Warning) and ignored | load path (`Get<T>` for a `Secret` key) |

`ValueType` is `typeof(T)`; `DefaultJson` is the default serialized once at construction.

### 5.4 Labels

`ILabelProvider.SettingLabel(key)` resolves `LabelKey` (`Setting_gl_posting_autoNumberOnPost`) by
§7.6's lookup under the request culture, falling back to the humanized last segment
(`Auto number on post`). The label serves Excel and MCP; the settings page renders
it from the client metadata (spec 0032 §7.3), which carries the key (§5.3), and the string pack,
which carries its text (§10.4).

### 5.5 Securables

`CoreFeature` registers, through spec 0014's `SecurableRegistryBuilder`, two actions per settings
resource:

- **`core.Settings.General`** × `Read` and × `Save` (`FilterRoot = null`; `Save` sensitive —
  step-up per spec 0014), for the typed row and `settings/refresh-caches`.
- **`core.Settings.<Category>`** × `Read` and × `Save` (`FilterRoot = null`, not sensitive), per
  `ISettingKeyRegistry.Categories` entry other than `general`. `Category` is written verbatim into
  the resource name (`core.Settings.gl`); comparison is ordinal-ignore-case, as for every
  securable.

What each grant admits:

- **`Read`** on a category, which a `Save` grant satisfies (spec 0014), admits it to
  `settings/details` (§6.2).
- **`Save`** admits it to `settings/save` (§6.3), whose step-up for the typed row is asserted in
  code.
- **`settings/client`** needs no securable: every member reads it, and it carries `Client`-visible
  keys only. `Server` values leave the server only through `details`, and their code defaults
  through the metadata (§1.2); `Secret` values never leave it.

### 5.6 The resolved views and the cache

```csharp
// Tellma.Core.Abstractions.Settings
public sealed record TenantSettings                     // immutable; cached under the settings tag
{
    public int TenantId { get; init; }
    public VersionTag Tag { get; init; }
    public IReadOnlyList<string?> Names { get; init; }
    public IReadOnlyList<LanguageInfo> Languages { get; init; }
    public MultilingualShape Shape { get; init; }
    public IReadOnlyList<ICalendarSystem> Calendars { get; init; }
    public TimeZoneInfo TimeZone { get; init; }
    public string SqlServerTimeZoneName { get; init; }
    public string? Region { get; init; }                   // the tenant's default region; null = each language's default
    public DigitStyle? Digits { get; init; }               // the tenant's default digits; null = the region's default
    public DateTimeOffset ModifiedAt { get; init; }
    public IReadOnlyDictionary<string, JsonElement> Entries { get; init; }
    public Func<string, string?>? Unprotect { get; init; }   // bound by the loader to the tenant-scoped protector; null when the host has none
    public T Get<T>(SettingKey<T> key);
    public DateOnly Today(TimeProvider clock);
}

public sealed record TenantSettingsForClient(
    int TenantId, IReadOnlyList<string?> Names, IReadOnlyList<LanguageInfo> Languages,
    IReadOnlyList<string> Calendars, string TimeZone, string? Region, DigitStyle? Digits,
    IReadOnlyDictionary<string, JsonElement> Entries)
{
    public const int FormatVersion = 1;
}

public interface ITenantSettingsCache                  // scoped façade over the singleton TenantSettingsStore (§3.2)
{
    Task<CacheResult<TenantSettings>> GetAsync();       // every member is keyed on the scope's tenant
    Task<(byte[] Json, string WireTag)> GetForClientAsync();
    TenantSettings? Peek();
}
```

| Member | Meaning |
|---|---|
| `Names` | `[Name1, Name2, Name3]` by language position 1..3. |
| `Languages` | One to three `LanguageInfo` in position order, resolved against `ILanguageCatalog`. |
| `Shape` | `Languages.Count` as `MultilingualShape`; the Queryex schema key (§7.4). |
| `Calendars` | One or two `ICalendarSystem`, primary first. |
| `TimeZone` / `SqlServerTimeZoneName` | The tenant zone as `TimeZoneInfo`, and the Windows id, read once per load from the platform's pinned CLDR zone table and never from the host's conversion, that spec 0012 binds to spec 0008's `TimeZone` slot. |
| `Region` / `Digits` | The tenant's default formats, below each user's own preference (spec 0014 §3.1). Negotiation reads `Region` (§9.2); the client reads both (spec 0024 §7.7). |
| `Entries` | Stored values by key, undeclared keys dropped; a `Secret` key's value as stored, protected. |
| `Get<T>` | The stored value parsed as `T`, else `DefaultValue`; a `Secret` value first run through `Unprotect`, which the loader binds to the tenant-scoped protector (§5.3); parsed once and memoized per entry. |
| `Today` | `clock.GetUtcNow()` converted to `TimeZone`, date part — the value spec 0012 binds to `today()`. |
| `TenantSettingsForClient` | Everything an authenticated member may know: names; languages (code, symbol, native name, direction); calendar codes; the IANA zone id; the region and digits; `Client`-visible entries, stored or default (the client never learns which), never a `Server` or `Secret` value and no related entities (§6.2). Materialized as pre-serialized UTF-8 JSON beside `TenantSettings`; `settings/client` writes the bytes and never serializes on the hot path. |
| `GetAsync` | `settings` kind: compares the snapshot's `settings` tag with the entry; a hit returns the instance with no round trip; a miss single-flight loads (§5.7). |
| `Peek` | The current entry when present and matching the snapshot; never loads. |

**Read path.** Spec 0011's request-context initializer chain calls `GetAsync()` after the
connect initializer (spec 0014, `Order` 100) and before negotiation (`Order` 200, §9.3); the value
lands on `RequestContext.TenantSettings`. On a cold connect the load rides the connect round trip
(§5.7); on a warm connect with an evicted entry, or one a loader batch's prelude outdated, it
costs one `Read` batch of its own — the "+1 cold" of §2.10. A stale entry a caller batch's
prologue discovers is refreshed by that same round trip (§5.7).

### 5.7 Cold load, the tenant-id guard, and provisioning

**Cold load** — `IDataBatchContributor` at `Order` 60, stage `Prologue`. On a caller's batch the
connect prologue of spec 0014 absorbs it, as it absorbs the prelude: the contributor adds no
statement of its own but hands the prologue its two statements and its parameter
`@tm_LoadSettings` — bound `1` when `ITenantSettingsCache.Peek()` is `null` or its tag differs
from the snapshot's at composition — and reads its two result sets from the prologue's result,
where they follow set 3 under `IF @tm_SettingsStale = 1 OR @tm_LoadSettings = 1`. The fresh rows
therefore arrive in the round trip that discovers the stale tag — the failed one on a `Validate`
or `Persist` batch, the served one on a `Read` batch (§2.6). On a loader's batch, which carries
no connect prologue, the contributor emits the statements itself, only when the cache missed,
bare after the prelude. Either way the prelude's tag read precedes the rows.

```sql
-- Cold settings load (prologue contributor at Order 60, after the tag read; on a caller batch under IF @tm_SettingsStale = 1 OR @tm_LoadSettings = 1; the loader asserts TenantId = the routed tenant, else a 500)
SELECT [Id], [TenantId], [Name1], [Name2], [Name3], [PrimaryLanguage], [SecondaryLanguage], [TertiaryLanguage],
       [PrimaryCalendar], [SecondaryCalendar], [TimeZone], [Region], [Digits], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById]
  FROM [core].[Settings];
SELECT [Key], [Value] FROM [core].[SettingEntries];
```

The loader asserts `TenantId`, resolves languages against the catalogue and calendars against the
registry — an unresolvable value (a pack removed after the tenant chose its calendar) falls back
to the platform default (`en`, `gc`, `UTC`) with a Critical `SettingsValueUnresolvable(column,
value)` log and a `tellma.settings.entries.invalid` count, never a crash — normalizes and converts
the zone, drops undeclared entries, parses every non-`Secret` entry against its key and keeps a
`Secret` entry as stored — neither parsed nor unprotected before `Get<T>` (§5.3) — builds both
views, and stamps the entry with the tag the prelude returned. The contributor reads the sets
whenever they are present and `Set`s the views under that tag; when the guard failed on
`SettingsStale`, spec 0014's runner re-runs this spec's initializer (§9.3) before recomposing, so
the recomposed batch sees the new shape, calendar pair, zone and `Today`.

**Tenant-id guard.** `TenantId` is not a partition key (the database is the tenant); it is a
routing guard against a catalog typo, a backup restored under the wrong name, or a sandbox cloned
from live. The loader compares it with the routed tenant id on every load; a mismatch is the
internal `TenantDatabaseMismatchException(ExpectedTenantId, ActualTenantId)`, fail-closed, logged
Critical as `TenantDatabaseMismatch(expected, actual)`, surfacing as a 500. `TenantId = 0` marks
the unprovisioned placeholder: it is accepted only in a `System` scope (`RequestContext.Kind =
System`, the provisioning run) and is a mismatch everywhere else.

**Provisioning.** `SettingsProvisioningStep` is spec 0011's `ITenantProvisioningStep` with
`Name = "core.settings"`, `Order = 15`, `Version = 1`, listed among spec 0011's platform steps
between `core.bootstrap-administrator` (10) and `core.blob-container` (20). It runs in the
migrator's step-runner scope (spec 0011's
`ITenantScopeFactory.CreateScopeAsync(snapshot, allowNonActive: true)`, `Kind = System`) and
completes the placeholder through the pipeline:

- **Defaults.** `TenantId` = the tenant's id, `Name1` = `TenantProvisioningContext.Tenant.Name1`,
  `PrimaryLanguage` = the distribution's default language, `PrimaryCalendar = 'gc'`,
  `TimeZone = 'UTC'`.
- **Seeded tenants.** A seeded tenant (spec 0011 §8, `Seed:Tenants`) that lists `Languages` or
  `Calendars` gets them instead, in order: the first code is the primary, the next the secondary
  (and tertiary for languages). They are validated as `save` validates them (§6.3 step 3).
- **Tags.** Because the step writes through the emitter, the `settings` tag bumps; the migrator's
  wholesale bump (§2.8) covers the `HasData` row itself.

**Example —** Acme's seed lists `Languages: ["en", "ar"]` and `Calendars: ["gc", "uq"]`, so tenant
1 starts with English primary and Arabic secondary, Gregorian primary and Umm al-Qura secondary.

The administrator changes the rest through `settings/save`.

## 6. The settings service

### 6.1 Contract

```csharp
// Tellma.Core.Settings (runtime; [ApiRoute("settings")] of spec 0015, registered by CoreFeature through contribution.ApiService<SettingsService>())
public sealed class SettingsService
{
    public Task<(byte[] Json, string WireTag)> ClientAsync();
    public Task<IReadOnlyDictionary<string, string>> EntityTagsAsync();
    public Task<TenantSettingsDetails> DetailsAsync();
    public Task<SettingsSaveResult> SaveAsync(TenantSettingsPatch patch);
    public Task RefreshCachesAsync();
}

// Tellma.Core.Abstractions.Settings
public sealed record TenantSettingsDetails(             // the editor's view: only the categories the caller holds Read on
    Settings? General, IReadOnlyDictionary<string, JsonElement> Values, IReadOnlyList<string> SetKeys,
    IReadOnlyDictionary<string, DateTimeOffset> EntryStamps, RelatedEntities Related);   // EntryStamps: one per stored row, by key

public sealed record TenantSettingsPatch(               // field mask; a listed null clears
    IReadOnlyList<string> Fields, string? Name1, string? Name2, string? Name3, string? PrimaryLanguage,
    string? SecondaryLanguage, string? TertiaryLanguage, string? PrimaryCalendar, string? SecondaryCalendar,
    string? TimeZone, string? Region, DigitStyle? Digits, IReadOnlyDictionary<string, JsonElement?>? Entries,
    DateTimeOffset? ExpectedModifiedAt,                                 // required only when Fields names a typed member
    IReadOnlyDictionary<string, DateTimeOffset?>? ExpectedEntryStamps,  // per listed entry: its stamp, or null when no row was read
    ConcurrencyMode Concurrency = ConcurrencyMode.Check);               // spec 0012's mode; Override skips every stamp check

public sealed record SettingsSaveResult(TenantSettingsDetails Details, TenantSettingsForClient Client, string SettingsTag); // SettingsTag: Client's wire tag (§2.7)
```

| Member | Annotation |
|---|---|
| `Client` | `[ApiAction]` `client`, member-only, idempotent, `Mutation = false` |
| `EntityTags` | `[ApiAction]` `entity-tags`, member-only, idempotent, `Mutation = false` |
| `Details` | `[ApiAction]` `details`, member-only, idempotent, `Mutation = false`; in code, one `IAccessEvaluator.Evaluate` over `core.Settings.General` and every category × `Read` (a `Save` grant satisfies `Read`, spec 0014), `ForbiddenException` (`NoGrant`, naming `core.Settings.General` × `Read`) when none is granted; the view holds the categories granted |
| `Save` | `[ApiAction]` `save`, member-only; in code (§6.3 step 1), `core.Settings.General × Save` when `Fields` names a typed member and `core.Settings.<Category> × Save` per listed entry key, through spec 0014's `RequireAsync`, which carries the typed row's step-up; bumps `permissions` and every `entity:*` name only when a language column changed (the Queryex schema shape and the columns of every cached list follow the languages), so an ordinary settings edit never cold-paths every user |
| `RefreshCaches` | `[ApiAction]` `refresh-caches`, resource `core.Settings.General`, action `Save`, idempotent; sensitive; bumps every tag |

### 6.2 `client`, `entity-tags` and `details`

- **`Client()`** returns the pre-serialized bytes and their wire tag
  (`ITenantSettingsCache.GetForClientAsync()`). The SPA does not call it, because spec 0025's
  `client/sync` returns the same bytes when its held tag differs.
- **`EntityTags()`** returns `ICacheableEntities.GetWireTagsAsync()`: `{ "gl.Center": "1.<guid>",
  … }`, keyed by entity name, for every cacheable entity of the composition.
- **Both** run on a `Read` batch through spec 0014's `IGuardedBatchRunner`, so the prelude keeps
  the snapshot current; on a warm instance neither adds a statement.

`Details()` serves the settings editor from one `Read` batch through the runner. The batch reads the
rows themselves, because the cache holds neither the typed row's audit columns nor a stamp per
entry:

- `Query<Settings>`, the typed row, when the caller holds `Read` on `core.Settings.General`;
- `Query<SettingEntry>` with `Select = "Key,Value,ModifiedAt"`, every stored row;
- the related queries below.

`General`, `Values`, `SetKeys` and `EntryStamps` are built from these rows, so a value and its stamp
come from one statement; undeclared keys are dropped, as the cold load drops them. The key
descriptors are in the client metadata (§5.3), not in this view.

- **`General`** is the typed row, present when the caller holds `Read` on `core.Settings.General`.
  Its `ModifiedAt` is the stamp `save` expects back.
- **`EntryStamps`** gives each stored row's `ModifiedAt`, the stamp `save` expects back for that
  entry.
- **`Values`** carries the current value of each key of a held category, stored or default, except
  a `Secret` key's.
- **`SetKeys`** names the keys a row exists for, which is all the editor learns about a secret.
- **`Related`** holds, for every key with `References`, the rows whose ids appear in the cached
  view's values when the batch is composed; an id the read rows hold but the cached view lacked is
  absent, and the editor shows it bare. The service runs one `Query<TEntity>` per referenced type:
  the generic closed over
  `SettingKey.References` once per type and cached, since spec 0012 offers no non-generic entity
  query. Each query is restricted through spec 0012's `KeySetRestriction("Id", IdList)` to those
  ids and to the target stack's `RelatedSelect` projection (spec 0015's `StackDescriptor`).
- **No row-level filter on `Related`,** as spec 0015 treats the related entities of a details read:
  a caller who may read a setting may read the display projection of what it points at. An id
  whose row no longer exists is absent, and the editor shows the bare id.
`settings/client` carries no related entities: its bytes are cached under the `settings` tag while a
referenced name changes under it, and the SPA resolves a `Client`-visible reference through the
cacheable lists or the picker.

### 6.3 `save`

`TenantSettingsPatch` has field-mask semantics: `Fields` lists the typed members and the entry
keys (as `entries.<key>`) the request sets; an unlisted member is untouched; a listed member whose
value is `null` **clears** it — which is what makes `SecondaryLanguage = null` expressible; a
listed entry whose value is `null` resets the key to its default and deletes the row.

The stamps are per row, so two administrators editing different keys never conflict:

- **The typed row.** `ExpectedModifiedAt` is its stamp, required only when `Fields` names a typed
  member; an entries-only save neither reads nor checks the typed row.
- **Each listed entry.** `ExpectedEntryStamps` carries its expected stamp: the row's `ModifiedAt`
  from `details` (`EntryStamps`), or `null` when no row was read.
- **Overwrite.** `Concurrency = Override` skips every stamp check.

**Example —** Farah and Omar open the `gl` settings category together. Farah saves
`gl.posting.autoNumberOnPost` with its entry stamp; Omar then saves `gl.posting.defaultCenterId`
with its own. Both succeed, because neither patch lists the other's key or a typed member.

Pipeline, two round trips through `IGuardedBatchRunner`:

1. **Authorization** before any batch, through spec 0014's `RequireAsync`, which raises the typed
   row's step-up: `core.Settings.General × Save` when `Fields` names any typed member;
   `core.Settings.<Category> × Save` for every distinct category of the listed entry keys
   (`general` maps to the typed row's securable); a request touching two categories needs both. A
   round recomposed under a stale tag decides every one of these grants again, for the user it is
   composed for, as in spec 0015 §5.1; a denial is `ForbiddenException`. The categories the answer
   covers are likewise decided from that user, here and in `details`.
2. **Validate batch**: `Query<Settings>` (the single row) only when a typed member is listed, and
   `Query<SettingEntry>` restricted to the listed keys through spec 0012's
   `KeySetRestriction("Key", StringList)`, with their `ModifiedAt`; a moved `settings` tag
   recomposes it (§2.6).
3. **Merge and validate** in memory (codes in §6.5):
   - **Typed members:** unknown field names; languages ∈ the distribution's declared set,
     distinct, tertiary ⇒ secondary; calendars ∈ the registry, secondary ≠ primary; the zone in
     the `core.TimeZone` set (§7.7), stored as the set spells it; the region trimmed and
     upper-cased, then either null or accepted by
     `ILanguageCatalog.IsRegionOffered`. An unknown `Digits` value fails spec 0016's enum binding
     before validation.
   - **Entries:** each entry key declared, its value deserializable as `T` (through the key's
     `JsonTypeInfo<T>` when supplied), and accepted by `Validate`. A `Secret` entry's value, once
     accepted, is protected (§5.3) and only the ciphertext reaches the row.
   - **Shape:** the merged row's new shape nulls `Name2`/`Name3` beyond it (§7.5). A blank name is
     stored as null.
   - **Stamps, under `Check`:** a listed typed member without `ExpectedModifiedAt`, or a listed
     entry without an expected stamp, is `Concurrency.StampRequired`. An entry whose row carries
     another stamp, exists when `null` was expected, or is gone when a stamp was expected is spec
     0015's `ConcurrencyException` (409, naming `ModifiedById` and `ModifiedAt` when a row
     exists). Nothing is written.
4. **Persist batch**:
   - `Save<Settings>` only when a typed member is listed, the merged row carrying
     `ExpectedModifiedAt` as `ModifiedAt` under the patch's `Concurrency`;
   - `Save<SettingEntry>` for changed and new entries: new rows with `Id = 0`, existing rows with
     their hydrated `ModifiedAt`, checked unless `Override`. A `UX_SettingEntries_Key` violation on
     an insert (a concurrent first write of the key) is `ConcurrencyException`, not `Unique`;
   - `Delete<SettingEntry>` `ByIds` for reset entries, with the hydrated stamps unless `Override`;
   - `BumpVersionTag` for `permissions` and every `entity:*` name when any of the three language
     columns changed;
   - the closing reads, which end the batch: `Query<Settings>`, `Query<SettingEntry>` with
     `Select = "Key,Value,ModifiedAt"`, and the related reads of every reference key whose id
     appears in the merged values of a category the caller reads.

   The executor adds the guard, the audit stamps, the history rows and the `settings` bump.
5. **Warm the writer and answer**: rebuild both views from the closing reads under
   `BatchOutcome.VersionTags["settings"]` and `Set` them; return `SettingsSaveResult`: `Details`
   for every category the caller reads, built from the same reads with a stamp for every stored
   row, listed or not, and `Client` with `SettingsTag`, its new wire tag (`VersionTag.ToWire`,
   §2.7), which the response header also carries. No reload.
6. **Mirror the names**: when the name group or the content-language list changed, spec 0011's
   `ITenantCatalog.RenameAsync(tenantId, names)` runs after the commit, registered through the
   persist batch's `OnCommitted` hook (spec 0012); a failure is logged, never surfaced, and the
   next save that changes them retries the mirror.

A language change also switches every subsequent request of the tenant to the schema of the new
`MultilingualShape` on this instance and, through the `permissions` bump, forces every user's next
request to recompose against it (§7.4); spec 0015's preprocessing nulls gated slots from then on.

### 6.4 `refresh-caches`

For use after out-of-band changes. One `Persist` batch through the runner:

- **Tenant tags.** `batch.BumpVersionTag(name)` for every name of `IVersionTagRegistry.Names`. The
  guard locks every row exclusively, in name order, and compares `settings` and `permissions`; the
  epilogue binds `@tm_tag`, bumps every name and overlays the post-batch snapshot (§2.5).
- **User tags.** One raw statement with `Writes = { core.UserStamps }` and
  `SqlOptions.Idempotent = true`:

```sql
-- settings/refresh-caches: both user-level columns of every user; @tm_tag is the batch's Guid
UPDATE [core].[UserStamps] SET [PermissionsTag] = @tm_tag, [PreferencesTag] = @tm_tag;
```

The action returns nothing. The response header carries the new tenant tags; the caller's own
`permissions` and `preferences` tags arrive with its next response. Every instance's next prelude
reconciles; every user's next request takes the cold path once. After the commit the epilogue
publishes `cache.changed` for the bumped names (§2.5's table), and the action adds
`{ tag: "preferences" }` to the tenant group, with no value: every user's tags moved.

### 6.5 Validation codes

Dotted PascalCase resource keys, rendered by spec 0016 through `IStringLocalizer` under the request
culture; the path is the patch member or `entries.<key>`.

| Code | Condition |
|---|---|
| `Required` | `Name1`, `PrimaryLanguage`, `PrimaryCalendar` or `TimeZone` cleared |
| `Settings.FieldUnknown` | a `Fields` entry names no typed member and no `entries.<key>` |
| `Settings.LanguageNotOffered` | a language outside `ILanguageCatalog.Offered` |
| `Settings.LanguagesNotDistinct` | two positions with one language |
| `Settings.TertiaryRequiresSecondary` | tertiary set while secondary is empty |
| `Settings.CalendarNotRegistered` | a code `ICalendarRegistry.TryGet` rejects |
| `Settings.CalendarsNotDistinct` | secondary = primary |
| `Settings.TimeZoneUnknown` | a zone outside the `core.TimeZone` set (§7.7) |
| `Settings.RegionNotOffered` | a `Region` that no offered language offers (`ILanguageCatalog.IsRegionOffered`) |
| `Settings.KeyUndeclared` | an entry key `ISettingKeyRegistry.Find` returns `null` for |
| `Settings.EntryTypeMismatch` | the JSON value does not deserialize as the key's `T` |
| the key's own code | returned by `SettingKey<T>.Validate` |
| `Concurrency.StampRequired` | under `Check`: `ExpectedModifiedAt` absent while a typed member is listed, or a listed entry without an expected stamp |

A stale stamp is spec 0015's `ConcurrencyException` (409), from §6.3 step 3 or the emitter's
comparison.

## 7. Languages and the multilingual shape

### 7.1 Contracts

```csharp
// Tellma.Core.Abstractions.Localization
public sealed record LanguageInfo(string Code, string NativeName, string Symbol, bool IsRightToLeft);

public enum DigitStyle { Latin, Native }                // stored as strings, like every enum

public sealed record LanguageFormats(
    string Language,                                    // "ar"
    string DefaultRegion,                               // the distribution's choice for an offered language ("SA"), else the catalogue's ("EG")
    IReadOnlyList<string> Regions,                      // the offered regions, ordinal order: "AE", "BH", …, "YE"
    string? NativeDigits);                              // a CLDR numbering-system id ("arab"); null when the language's digits are Latin

public interface ILanguageCatalog
{
    IReadOnlyList<LanguageInfo> Offered { get; }
    IReadOnlyList<LanguageInfo> All { get; }            // every described language, catalogued or added, offered or not
    LanguageInfo? Find(string code);                    // over All
    bool IsOffered(string code);                        // a bare language code ("ar"); "ar-SA" is not offered
    LanguageFormats Formats(string language);           // any catalogued or added language; KeyNotFoundException for an unknown code
    bool IsRegionOffered(string region);                // the region is offered with at least one offered language
}

public static class CoreStrings
{
    public const string BaseName = "Tellma.Core.Resources.Strings";
    public const string Assembly = "Tellma.Core";
}

public interface ILabelProvider
{
    string EntityLabel(Type entityType, bool plural = false);
    string PropertyLabel(Type entityType, string propertyName);   // a slot carries " (E)" / " (ع)" when the tenant has several languages
    string NavigationLabel(Type entityType, string navigation);   // "Parent", "CreatedBy"
    string CollectionLabel(Type entityType, string collection);   // a [NotMapped] child collection
    string ActionLabel(Type entityType, string action);           // the action name: "take-over", "preferences/set"
    string SettingLabel(SettingKey key);
    string EnumValueLabel(Type enumType, string value);
    string ValueLabel(string set, string value);                  // a value set's label (§7.7); the value itself when the set lacks it
    // key-resolving twins (§7.6): the first key of the call's chain that a neutral Strings resource declares; null when none
    string? EntityLabelKey(Type entityType, bool plural = false);
    string? PropertyLabelKey(Type entityType, string propertyName);
    string? NavigationLabelKey(Type entityType, string navigation);
    string? CollectionLabelKey(Type entityType, string collection);
    string? ActionLabelKey(Type entityType, string action);
    string? SettingLabelKey(SettingKey key);
    string? EnumValueLabelKey(Type enumType, string value);
    string? ValueLabelKey(string set, string value);              // null as well for a literal label
}
```

### 7.2 The catalogue

The catalogue is **data in code** in `Tellma.Core`'s `LanguageCatalog`: a frozen list of every
language the platform can *describe*, additive by platform pull request, reachable through `All`,
which lists it, and `Find`, which searches all of it so that a tenant whose stored language a
distribution stopped offering still resolves its column labels. Initial entries (`Code`, `Symbol`):
`en E`, `ar ع`, `am አ`, `om Om`, `ti ት`, `so So`, `sw Sw`, `fr F`, `es Es`, `pt P`, `de D`, `tr T`,
`ur ا`, `hi हि`, `zh 中`. `Symbol` is the short native-script mark used in labels; symbols are
unique across the catalogue and every code is a predefined culture (both pinned by tests).
Describing a language is not shipping its strings, so a catalogue entry is safe before any translation
exists. Offering one is not: it needs a `Tellma.Core` satellite (§1.3), whose missing keys then fall
back to English one by one (§10.3). `Find` and `IsOffered` compare ordinal-ignore-case.

Each entry also carries its formats (`LanguageFormats`, §7.1), fixed in code so a host's ICU
version never changes what a user may store:

- **Regions.** Every region `R` for which .NET 10 predefines the culture `<language>-R`: 243
  pairs (26 for `ar`, 104 for `en`). `zh` adds `CN`, `HK`, `MO`, `SG` and `TW`, alias names that
  both .NET and browsers resolve. Browsers resolve every pair, except that Chromium lacks the
  `om`, `ti` and `so` pairs; the client covers those with a fallback (spec 0024 §7.7). `en-SA`
  exists nowhere, so `SA` is not an English region.
- **Native digits.** `ar` → `arab`, `ur` → `arabext`, `hi` → `deva`; every other language →
  `null`.
- **Default region.** The distribution's choice for an offered language (§7.3); otherwise `en` →
  `GB` and every other language → its CLDR likely region (`ar` → `EG`, `am` → `ET`, `fr` →
  `FR`, `ur` → `PK`).

**Example —** `Formats("ar")` in Acme is `("ar", "SA", ["AE", …, "YE"], "arab")`;
`IsRegionOffered("AE")` is true, because `AE` is offered with `ar` and with `en`.

### 7.3 The distribution's declaration and the tenant's validation

`tellma.Languages(codes)` declares the offered set once.

- **The distribution default.** The first code's language is the **distribution default**, used
  when negotiation finds nothing and the tenant's primary is not offered.
- **A default region per language.** A code may carry the region the language's users get by
  default, so Acme declares `tellma.Languages(["en-GB", "ar-SA"])`. Only the language is offered
  and stored (`ar`). A region outside the language's `Regions` is a startup problem.
- **Added languages.** `tellma.AddLanguage(info, formats)` adds a language the catalogue does not
  describe, with its `LanguageFormats` under the same code (its regions, default region and native
  digits). So `Formats` covers every offered language. An added language is described at once and can be
  offered only when a `Tellma.Core` satellite for it is present; otherwise startup fails (§1.3).

The startup checks are §1.3. `SatelliteResourceLanguages` in the distribution's project trims
shipped satellites to the declared set (a build-side optimization, not required for correctness).
Packs declare no language support in this release: a pack lacking a tenant's language falls back
to English string by string.

A tenant's content languages (`core.Settings`) must be offered, distinct, and tertiary ⇒ secondary
(§6.5). They decide which `Name1`/`Name2`/`Name3` column holds which language and how those columns
are labelled, and nothing else.

### 7.4 `MultilingualShape` and the Queryex schema

Spec 0012's `IQueryexSchemaProvider.GetSchema(shape)` returns one immutable schema per shape —
`Primary`, `PrimaryAndSecondary`, `All` — omitting slots 2 and 3 of `[Multilingual]` groups
beyond the shape: at most three schemas per process, built lazily, shared by every tenant with that
shape. Each schema also declares the group's own name as a localized field over the slots it holds
(§7.5); the reader's slot is a compile option and never another schema (spec 0010 §F.24). The tenant's
shape is `TenantSettings.Shape`, selected per request from the settings cache,
so a settings change that adds a language switches variants on the next request with no cache to
flush; the engine's own caches, keyed on schema identity (spec 0008 §16), are shared across
tenants. Physical columns are never gated, so a query compiled a moment before a change still
executes; a model change (a deployment) is the only other invalidation. Row-level-security
composition and child-entity path rewriting are `FilterTree` work, never schema variants.

### 7.5 `[Multilingual]` semantics

`[Multilingual]` (declared in `Tellma.Core.Abstractions.Entities` with spec 0012's entity contract)
sits on slot 1 of a text group, `Name1`, whose name less its `1` names the group. The slots `Name2` and
`Name3` are found by name and must be nullable strings of the same maximum length (startup check by spec
0012's metadata builder, whose §2.6 has the whole rule). What the declaration produces: schema gating
(§7.4); the slot labels (§7.6); Excel column mapping through the shape (spec 0019); search across the
group (spec 0015); and **gated slots are nulled** by spec 0015's preprocessing before validation, so a
client that still sends `name3` after the tertiary language was removed writes nothing. An Excel column
mapped to a gated slot is spec 0015's `Import.LanguageNotConfigured` when a value is supplied. A slot
beyond the tenant's shape is absent from the wire (spec 0016).

**The logical name.** `Name` without a number is a read-only field with no column, "the name in the
reader's language":

- **One slot rule.** The reader's slot is `ContentLanguageIndex` (§9.2) of `LocalizationScope.Current`
  (§10.2) when a scope is open, else of the request, held to the slots the tenant's shape has. Work with
  no reader uses slot 1. Every surface that picks a language takes it from here.
- **Null-only fallback.** `Name` reads the reader's slot, and `Name1` when that slot is null. Every write
  path stores a blank slot as null, `settings/save` and the user's own profile included, so the fallback
  tests nothing else.
- **`Name1`, `Name2` and `Name3`** each read their own column, verbatim.

**Example —** a tenant holds English and Arabic, and a center is `{ Name1: "East", Name2: null }`. An
Arabic reader's `Name` is "East", and `Name2` is null for everyone.

### 7.6 Labels

`ILabelProvider` resolves under the request culture by convention, with no per-entity code, for
Excel, MCP and message composition; the SPA renders the same keys from the string pack (§10.4).

**One lookup.** Every key below is looked up in the merged dictionary that `StringPackComposer`
builds for the request culture's language (§10.4), then in the English one. The dictionary holds
the `Strings` of every composed feature assembly, and a key has one owner because the composer
refuses a key that two assemblies declare. So no lookup names an assembly: an entity declared in
`Tellma.Module.Gl.Abstractions` finds `Gl_Center_Name` in `Tellma.Module.Gl`'s `Strings`.

| Call | Lookup order |
|---|---|
| `PropertyLabel(T, p)` | `<Schema>_<Entity>_<Property>` (the key grammar of §10.1) → `<Property>` (Core ships `Name`, `Code`, `IsActive`, `Description`, `CreatedAt`, …) → the humanized property name |
| a multilingual group, `PropertyLabel(T, "Name")` | the group's own chain, as a property's: "Name", with no suffix |
| a slot `<Name>1`, `<Name>2`, `<Name>3` | the group's label + `" (" + Symbol + ")"` of the tenant language at that position (`Name (E)` for `Name1`, `Name (ع)` for `Name2`); for a mono-lingual tenant `Name1` carries no suffix; a slot beyond the shape has no label and is not offered |
| `EntityLabel(T)` | `<Schema>_<Entity>` → the humanized class name |
| `EntityLabel(T, plural: true)` | `<Schema>_<Entity>_Plural` → the singular label; serves Excel sheet names (spec 0019) and list titles |
| `NavigationLabel(T, n)` | `<Schema>_<Entity>_<Navigation>` → the foreign key's `PropertyLabel` chain, its shared key included → `<Navigation>` (Core ships `Parent`) → the humanized navigation name |
| `CollectionLabel(T, c)` | `<Schema>_<Entity>_<Collection>` → the child entity's `EntityLabel(plural: true)` |
| `ActionLabel(T, a)` | `<Schema>_<Entity>_Action_<Name>` (`<Name>` per §10.1) → `Action_<Name>` (Core ships `Action_Activate`) → the humanized action name |
| `EnumValueLabel(E, v)` | `<Schema>_<Enum>_<Value>` → the humanized value |
| `SettingLabel(key)` | §5.4 |

The same provider serves Excel headers (spec 0019) and validation messages naming a field (spec
0016).

**Shared member keys.** Core ships the shared `<Property>` key of the conventional columns every entity
or tree carries, so no entity declares its own: `Id`, `CreatedById`, `ModifiedById`, `SubtreeCount` and
`ActiveSubtreeCount` among them. A `CreatedBy` navigation therefore takes its label from `CreatedById`.

**Key-resolving twins.** Each call has a twin method (`PropertyLabelKey`, …) that returns the first
key of its chain that the English merged dictionary holds (the neutral `Strings` of every composed
feature), or `null`. For a slot of a multilingual group (`Name1`, `Name2`, `Name3`) it returns the
group's key.

- **Who uses them.** Spec 0029's emit writes these keys into the client metadata, so the client
  never walks a chain.
- **Extra chains.** The emit adds two chains of its own, for the create label and an action's
  argument fields (spec 0029 §2.4; their keys are in §10.1).

### 7.7 Value sets

A **value set** is a named enum whose values come from a provider rather than a C# type: a string
property tagged `[ValueSet]` is an `enum` on every surface (filters, report displays, Excel, MCP,
the client's controls), so "users by preferred language" groups by "العربية", not by `ar`.

```csharp
// Tellma.Core.Abstractions.Localization
[AttributeUsage(AttributeTargets.Property)]
public sealed class ValueSetAttribute(string name) : Attribute;          // on a string property; inherited

public sealed record ValueSetEntry(string Value, string? LabelKey, string? Label);   // exactly one of LabelKey and Label

public sealed record ValueSetDescriptor(string Name, IReadOnlyList<ValueSetEntry> Values,   // Name: "<schema>.<PascalCase>"
    IReadOnlyDictionary<string, string>? Aliases = null);              // another spelling → a value; never a value itself

public interface IValueSetRegistry                                       // singleton; built at composition
{
    IReadOnlyList<ValueSetDescriptor> All { get; }
    ValueSetDescriptor? Find(string name);                               // ordinal
}

public static class CoreValueSets
{
    public const string Language = "core.Language", Calendar = "core.Calendar",
        TimeZone = "core.TimeZone", Region = "core.Region";
}
```

Core registers four sets; a pack or a distribution adds its own through spec 0011's
`FeatureContribution.ValueSet(descriptor)`:

| Set | Values, in order | Label |
|---|---|---|
| `core.Language` | the catalogue's codes (§7.2), then each `AddLanguage` code | the language's `NativeName`, a literal ("العربية" in every UI language) |
| `core.Calendar` | `ICalendarRegistry.Codes` | the key `Calendar_<code>` |
| `core.TimeZone` | `QueryexTimeZones.Ids`, Queryex's current zone ids in ordinal order (spec 0010 §F.22) | the id, a literal |
| `core.Region` | the union of the regions of every catalogued and added language, ordinal | the key `Region_<code>` |

- **Build-time values.** A set is fixed per deployment and tenant-independent, so spec 0029's emit
  writes each one once, in the Entities chunk's `enums` section, beside the C# enums.
- **A set is wider than an offer.** `core.Language` and `core.Region` hold every value the
  platform can describe, so a stored value a distribution stopped offering still renders its
  label; offering is a domain rule (§6.5, spec 0018 §3.2).
- **One zone list.** `core.TimeZone` is Queryex's table, so every zone a user can pick compiles in
  `local(…, tz)` and no second list exists. A zone offset is no label, since it changes with DST;
  the client adds it to picker options only (spec 0032 §4.2).
- **Zone aliases.** `core.TimeZone`'s `Aliases` is `QueryexTimeZones.Aliases`: the ids a browser
  reports for a current id, such as `Asia/Calcutta` for `Asia/Kolkata` (spec 0010 §F.22). The emit
  writes them once, with the set (spec 0029 §2.2), and the client maps the device zone through them
  before it compares or saves it (spec 0024 §7.8). An alias is not a value, so the save rule
  refuses it like any other id outside the set.
- **The save rule.** The pipeline (spec 0015 §6.6) refuses a changed value outside its property's
  set with 422 `Validation.ValueNotInSet` at the property, and passes an unchanged stored value. A
  value matches ignoring case and is stored as the set spells it. Where a validator already recorded
  an error at the property, that code stands alone, so the narrower codes win: spec 0018's `Users.*`
  and spec 0020's `Schedules.TimeZoneUnknown`. `settings/save`, which does not run that pipeline,
  applies the sets in its own step 3 (§6.3).
- **Labels.** `ILabelProvider.ValueLabel(set, value)` renders the key, by §7.6's lookup, or the
  literal, under the request culture for Excel and MCP; `ValueLabelKey` is its key-resolving twin
  (§7.6).
- **Queryex.** A value-set property stays a `String`: filters compare the stored value.
- **Startup gates.** `[ValueSet]` names a registered set and sits on a `string` property; set
  names are unique and differ from every emitted C# enum name; a set's values are unique ignoring
  case, and each entry carries exactly one of `LabelKey` and `Label`; each alias maps to one of its
  set's values and is none of them, ignoring case. The `core.time-zones` warning is §1.3's.

Tagged properties: `core.Settings`' language, calendar, zone and region columns (§5.2); spec
0014's `User.PreferredLanguage`, `PreferredCalendar`, `PreferredTimeZone` and `PreferredRegion`;
spec 0020's `Schedule.TimeZoneId`.

## 8. Calendars

### 8.1 Contracts

```csharp
// Tellma.Core.Abstractions.Calendars
public static class CalendarCodes
{
    public const string Gregorian = "gc";
    public const string UmAlQura = "uq";
    public const string Ethiopian = "et";
}

public enum DateStyle { Short, Medium, Long, Full }

public interface ICalendarSystem
{
    string Code { get; }
    System.Globalization.Calendar Calendar { get; }
    int MonthCount { get; }
    DateOnly MinSupported { get; }
    DateOnly MaxSupported { get; }
    (int Year, int Month, int Day) Decompose(DateOnly date);
    string Format(DateOnly date, CultureInfo culture, DateStyle style);
    string Format(DateTimeOffset instant, TimeZoneInfo zone, CultureInfo culture, DateStyle style,
        bool includeTime = true);
    string MonthName(int month, CultureInfo culture, bool abbreviated);
    DateOnly? TryParse(string text, CultureInfo culture);
}

public interface ICalendarRegistry
{
    IReadOnlyList<string> Codes { get; }
    ICalendarSystem this[string code] { get; }
    ICalendarSystem? TryGet(string code);
}
```

| Member | Meaning |
|---|---|
| `Calendar` | A BCL `Calendar` for arithmetic only; never assigned to a `DateTimeFormatInfo`. |
| `MonthCount` | 12, or 13 for `et`. |
| `MinSupported` / `MaxSupported` | The exact range the system converts without approximation; validators warn beyond it. |
| `Decompose` | Calendar year, month, day of a Gregorian `DateOnly`. |
| `Format(date, …)` | The platform's own rendering by `DateStyle`; digits always ASCII. |
| `Format(instant, zone, …)` | Converts to `zone`, then formats the date and, when `includeTime`, the time in the culture's short time pattern. |
| `MonthName` | From Core's resources for `uq`/`et` (`Calendar_uq_Month1` … `Calendar_et_Month13`), from the culture's `DateTimeFormat` for `gc`. |
| `TryParse` | The inverse of `Format(…, Short)` and of the numeric `yyyy-MM-dd` form in this calendar; `null` on failure. Used by spec 0019's text-date import. |
| `ICalendarRegistry` | The systems composed into the distribution, by code; `this[code]` throws `KeyNotFoundException`. `TryGet` compares ordinal-ignore-case. |

### 8.2 The three systems

`Tellma.Core.Calendars` implements and `CoreFeature` registers: `gc` over `GregorianCalendar`;
`uq` over `UmAlQuraExtendedCalendar` (below); `et` as a port of the
Ethiopian calendar (Julian-day-number conversion, 13 months, leap rule `year % 4 == 3`, single era,
AD 1752-09-14 … 2500-01-01, conformance vectors in §12). The codes are the strings spec 0008 §10.4
reserves for the `cal` argument; the startup check asserts agreement. A distribution registers a
further system through `contribution.Calendar<TCalendar>()`.

**`UmAlQuraExtendedCalendar`** is .NET's Umm al-Qura table for AH 1318 … 1500 (AD 1900-04-30 …
2077-11-16, the exact range `MinSupported` and `MaxSupported` state), and the tabular Hijri calendar
(adjustment 0) outside it, from AD 622-07-18.

- **The seam.** Muharram 1501 starts on the day after the table ends and has 29 days (AD 2077-11-17 …
  2077-12-15), so within it a date is one day off the tabular calendar. From Safar 1501 every date
  equals CLDR's `islamic-tbla`.
- **Before the calendar's epoch** a date has no year in it. It renders as `yyyy-MM-dd gc`, which
  `TryParse` refuses.

Queryex reads Umm al-Qura months from a table: spec 0010 §F.11 emits `'uq'` over
`core.CalendarMonths`, which spec 0012 §11.1 maps as the schema's calendar map.

**`core.CalendarMonths`** — non-temporal; no audit; no sequence; no UDTT; not an entity; absent
from the Queryex schema except as the calendar map.

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Calendar` | `varchar(2)` | no | `PK_CalendarMonths` (`Calendar`, `Year`, `Month`) | `uq` |
| `Year` | `int` | no | PK | AH 1318 … 1500 |
| `Month` | `int` | no | PK | 1 … 12 |
| `StartDate` | `date` | no | `UX_CalendarMonths_Calendar_StartDate` (`Calendar`, `StartDate`) | the month's first Gregorian day |
| `EndDate` | `date` | no | | exclusive: the day after the month's last day |

A migration's `HasData` seeds every Umm al-Qura month from AH 1318 to 1500 (2,196 rows), computed
from .NET's `UmAlQuraCalendar` when the migration is written. Months are contiguous and never
overlap per calendar; the unique index on (`Calendar`, `StartDate`) serves the one-row lookup of
spec 0010 §F.11.

Tenant settings carry `PrimaryCalendar` (required, default `gc`) and `SecondaryCalendar`; a user
may prefer either through spec 0014's `User.PreferredCalendar`; a request may override with the
`Tellma-Calendar` header (§9). A code outside `ICalendarRegistry.Codes` in a preference is spec
0018's validation error `Users.CalendarUnknown`; a code outside the tenant's pair, in a preference
or in a header, is ignored by negotiation (§9.2).

### 8.3 Formatting rules

Calendar-aware formatting is platform code: `Format` decomposes through the `Calendar` object and
renders one of four styles — `Short` numeric in the culture's date order and separator; `Medium`
day, abbreviated month, year; `Long` day, full month, year; `Full` with the weekday name from the
culture. It never assigns a calendar to `DateTimeFormatInfo` (impossible for custom calendars and
for calendars outside a culture's `OptionalCalendars`) and never routes through `-u-ca-` culture
names. A `'uq'` date outside the Umm al-Qura table renders by §8.2's tabular extension, documented in the
member's remarks as an approximation; `MinSupported` and `MaxSupported` expose the exact range.

## 9. Time zones, negotiation, and the request context

### 9.1 Two zones

`core.Settings.TimeZone` is the **tenant zone**, a business fact: spec 0012 binds spec 0008's
`Today` slot to `TenantSettings.Today(clock)` and the `TimeZone` slot to
`TenantSettings.SqlServerTimeZoneName`, so two colleagues filtering `PostingDate = today()` see the
same rows and no client controls a security-relevant filter. The **display zone**
(`LocalizationContext.TimeZone`, `RequestContext.TimeZone`) formats instants in messages and
Excel cells and is negotiated per request; there is no `X-Today` header.

### 9.2 Negotiation

```csharp
// Tellma.Core.Abstractions.Localization
public sealed record LocalizationContext(               // copied onto RequestContext by the initializer at Order 200
    CultureInfo Culture, ICalendarSystem Calendar, TimeZoneInfo TimeZone, int ContentLanguageIndex,
    IReadOnlyList<LanguageInfo> ContentLanguages,       // the tenant's, in position order; empty outside a tenant; labels name slots by them (§7.6)
    string Language,                                    // the negotiated language as the catalogue spells it ("ar")
    string CultureTag);                                 // the negotiated pair ("ar-SA"), whatever culture the host resolved it to

public sealed record NegotiationInput(
    string? AcceptLanguage, string? CalendarHeader, string? TimeZoneHeader, string? PreferredLanguage,
    string? PreferredCalendar, string? PreferredTimeZone, string? PreferredRegion, string? MessageLanguage,
    string? MessageCalendar, TenantSettings Settings);

public interface ILocalizationNegotiator
{
    LocalizationContext Negotiate(NegotiationInput input);   // override -> header -> preference -> tenant -> distribution default; extensions stripped; never throws
}
```

| Value | Override | 1st | 2nd | 3rd | 4th |
|---|---|---|---|---|---|
| Language | `MessageLanguage` when offered by `ILanguageCatalog.Offered` | `Accept-Language`: q-ordered, first three ranges; `-u-`/`-x-`/`-t-` extensions stripped; matched by language subtag with parent fallback against `ILanguageCatalog.Offered` | `PreferredLanguage` | tenant `PrimaryLanguage` when offered | the distribution default |
| Region | — | the matched range's region (`ar-SA` → `SA`) | `PreferredRegion` | tenant `Region` | the language's `DefaultRegion` |
| Calendar | `MessageCalendar` when ∈ `ICalendarRegistry.Codes`, even outside the tenant's pair | `Tellma-Calendar`: a code ∈ the tenant's pair | `PreferredCalendar` when ∈ the pair | tenant `PrimaryCalendar` | — |
| Display zone | — | `Tellma-Time-Zone`: an id of the `core.TimeZone` set (§7.7) | `PreferredTimeZone` | tenant `TimeZone` | — |

`Accept-Language` sits first because the SPA sets it explicitly to the user's chosen language and
region on every call, while non-browser clients fall through to the stored preference. A header
value that is present but invalid — an unknown calendar code, an unparseable range, an unknown
zone — is **ignored** with a `tellma.localization.headers.rejected` count, never a 400: a stale
browser must not lock a user out. The response carries `Content-Language` and `Tellma-Calendar`
with the *effective* values (spec 0016), so a client that drifted (the administrator removed the
secondary calendar) keeps working and corrects itself. The header names are spec 0016's
`TellmaHeaders`; the negotiator sees values only.

`MessageLanguage` and `MessageCalendar` are a surface's fixed choice for the language and calendar
of its messages, not the user's: the MCP surface passes them (spec 0016 §11.4), the web surface
passes neither. `ContentLanguageIndex` (1..3) is derived from the culture the rest of the
negotiation yields (header → preference → tenant primary), never from `MessageLanguage`: the
position of the tenant content language whose language subtag equals that culture's, else 1, so a
message in the override language still names records in the user's content language. It is the
reader's slot of §7.5, used wherever the server must pick "the" name of an entity (a message naming a
record, an export's default name column) and to resolve a `LocalizedText` argument (spec 0021 §2.4); no
stored preference exists for it.

The negotiated culture, `RequestContext.Culture`, is `<language>-<region>` (`ar-SA`). At every
step of the Region row, a region not offered with the negotiated language is skipped. The SPA
sends the pair it resolved in `Accept-Language`. It adds a `-u-nu-*` extension when the user's
digits need one; the server ignores the extension (spec 0024 §7.7).

- **Pinned formats.** The negotiated `CultureInfo` is named `<language>-<region>` and carries CLDR 48's
  Latin-digit Gregorian formats, set field by field from data that ships with `Tellma.Core`. So two hosts
  with different ICU versions render one text. The data makes two corrections to CLDR: the numeric dates
  of `om` and `ti` stay day-first (`dd/MM/yyyy`), as the client writes them, and `ar-SA` and `ar-SO` use
  `%` as their percent sign. A pair outside the catalogue, which only an added language has, takes the
  host's formats.
- **Latin digits in server text.** Server text (emails, MCP, problem details) always
  shows "1,234,567.89", never the hybrid "1٬234٬567٫89" .NET prints for `ar-SA`. A user whose
  digits are `Native` sees Arabic-Indic digits in the app and Latin ones in server text (Review
  flag 7).
- **No bidi controls in server text** (spec 0024 §7.9). The culture's number and date patterns drop
  the directional marks CLDR's Arabic data carries (U+200F between date parts, U+061C before a
  minus sign), so a date or amount pasted from an email or an export stays a date or a number.
- **Gregorian.** The culture sets `DateTimeFormat.Calendar = GregorianCalendar` where
  `OptionalCalendars` allows it (true for every catalogue pair; pinned by test), so any incidental
  `ToString()` prints Gregorian and calendar rendering is always explicit through
  `ICalendarSystem`.

**Example —** in Acme (`ar-SA` declared):

- A user with `PreferredRegion = AE` gets `ar-AE`, both from the SPA (which sends `ar-AE`) and
  over MCP (which sends no header).
- A user with no preference, in a tenant with no `Region`, gets `ar-SA`.
- A script sending `en-SA` for that same user gets `en-GB`: `SA` is not offered with `en`, so the
  region falls through to `en`'s default.

### 9.3 The initializer and the context

`CoreFeature` registers spec 0011's `IRequestContextInitializer` at `Order` 200. The initializer:

1. receives the context spec 0014's connect initializer (`Order` 100) produced — `UserId` and,
   through the `preferences` cache, the caller's `PreferredLanguage`, `PreferredCalendar`,
   `PreferredTimeZone` and `PreferredRegion` — and spec 0011's
   `RequestContextInputs(AcceptLanguage, RequestedCalendar, RequestedTimeZone, Client,
   MessageLanguage, MessageCalendar)`;
2. ensures `TenantSettings` (§5.6), which carries the tenant's `Region`;
3. calls `Negotiate` with the three headers, the four preferences and the two message inputs
   (§9.2);
4. returns the context with `Language`, `Culture`, `CultureInfo`, `Calendar`, `CalendarSystem`,
   `TimeZone`, `TenantTimeZone`, `Today`, `ContentLanguageIndex` and `TenantSettings` set.

An initializer cannot set the thread cultures, because what an awaited call sets does not flow back to
its caller. The front door does it once the chain has run: `RequestContext.ApplyCultures()` sets
`CultureInfo.CurrentCulture` and `CurrentUICulture`, which then flow with the execution context. So does
every caller that replaces the context, spec 0014's runner included.

The scoped context is the source of truth and the thread cultures are set from it, never the other
way round. `RequestLocalizationMiddleware` is not used: its default culture is static and this one
is per tenant. Spec 0014's runner re-runs this initializer after applying a prologue's fresh
settings (§5.7), so a recomposed batch sees the new context.

A background scope (spec 0011 §4.4), a job's or a provisioning step's, carries no locale field in
its snapshot: the scope factory runs this initializer with empty `RequestContextInputs`, so the
locale fields resolve from the run-as user's stored preferences, then the tenant's settings, through
the same negotiator with no headers.

## 10. Resources and ICU messages

### 10.1 Files and keys

Each assembly with user-facing text ships `Resources/Strings.resx` (neutral = English,
`NeutralResourcesLanguage("en")`) with satellites `Strings.<lang>.resx`, and a marker class
`Strings` in its `Resources` namespace (`Tellma.Core.Resources.Strings`,
`Tellma.Module.Gl.Resources.Strings`) — the base name the folder-and-file convention yields with no
`ResourcesPath`. Keys are `PascalCase_Underscored`. A label key begins with the qualified entity
name, spec 0012's `EntityMetadata.Name`, with the schema in PascalCase and `.` as `_`: labels
`<Schema>_<Entity>`, `<Schema>_<Entity>_Plural` and `<Schema>_<Entity>_<Property>` (`gl.Center` →
`Gl_Center`, `Gl_Center_Plural`, `Gl_Center_Name`; `core.User` → `Core_User_Email`); an enum's
values `<Schema>_<Enum>_<Value>` under the schema of the entities that carry it
(`Gl_CenterType_Abstract`); the bare `<Property>` keys of Core's `Strings` are the shared fallback
of §7.6. A multilingual group has one key, under its own name, and its slots have none. The prefix
keeps two packs that each ship an `Invoice` apart in one string pack (§10.4).
Settings are `Setting_<key with '.' → '_'>`; a validation code is looked up as written, `.` → `_`
(`Settings.LanguageNotOffered` → `Settings_LanguageNotOffered`); problem titles and details are
`Problem_<code with '-' → '_'>` and `Problem_<…>_Detail` (`Problem_concurrency_conflict`); month
names `Calendar_<code>_Month<n>`. For `IStringLocalizer<Strings>` a pack references
`Microsoft.Extensions.Localization.Abstractions`, and it addresses Core's strings through
`IStringLocalizerFactory.Create(CoreStrings.BaseName, CoreStrings.Assembly)` — the framework's own
API, never a type from `Tellma.Core`.

Further key conventions:

- **Keys built from a key.** A job handler's label is `JobHandler_<key>`, a notification type's text
  `Notification_<key>` and its settings label `NotificationType_<key>`; each maps `.` to `_` and
  keeps hyphens (`core.job.pending-confirmation` → `Notification_core_job_pending-confirmation`).
  `Problem_` is the one family that maps `-` to `_`, because problem codes are kebab-case.
- **Navigations and collections.** `<Schema>_<Entity>_<Navigation>` and
  `<Schema>_<Entity>_<Collection>` (`Gl_Center_Parent`), with the fallbacks of §7.6.
- **Actions.** `<Schema>_<Entity>_Action_<Name>`, where `<Name>` is the action name PascalCased
  with `/` removed (`take-over` → `TakeOver`, `preferences/set` → `PreferencesSet`); the shared
  fallback is Core's `Action_<Name>` (`Action_Activate`).
- **Queryex diagnostics.** `Queryex_<code>` in Core (`Queryex_QX3001`), with the named arguments
  of spec 0008 Appendix A.
- **Display names.** Core's `Entity_DisplayNameFallback` ("#{id}") (spec 0029 §5.2). The prefix
  separator " - " is fixed, never a resource, so search can split on it.
- **Client entity labels**, which spec 0029's emit resolves:
  - `<Schema>_<Entity>_New` ("New customer"), with Core's `Entity_New` ("New") as the fallback
    (spec 0029 §2.4);
  - `<Schema>_<Entity>_Action_<Name>_<Field>` for an action's argument field (spec 0029 §2.4).
- **The boot page.** `Boot_*`, in Core (spec 0024 §4.2).
- **The distribution's brand**, optional keys in the distribution's own `Strings`:
  - `Distribution_DisplayName` and `Distribution_Copyright` override spec 0011 §8's `DisplayName`
    and `Copyright` per language;
  - `Distribution_ShortName` is the installed app's short name (spec 0024 §5.1);
  - `Distribution_About` is the About dialog's description (spec 0024 §3.1, spec 0027 §11.1).
- **The settings page.** `SettingCategory_<category>` (Core: `SettingCategory_general`
  "General"), `SettingGroup_<category>_<group with '.' → '_'>`, and an optional
  `Setting_<key>_Description`.
- **Access.** `Securable_<resource with '.' → '_'>`, `Access_Problem_<code>` and
  `Access_Reason_<reason>` (Core: `Access_Reason_self` "Their own records");
  `Feature_<name with '.' → '_'>`, a feature's group label in the permissions editor (spec 0032
  §12.4).
- **The `forbidden` problem.** `Problem_forbidden_Detail` is an ICU `select` on the 403's `reason`
  (`no-grant`, `outside-filter`, `restricted-path`; spec 0014 §5.3).
  - **Wording.** It is worded as the SPA's messages (spec 0024 §11), so MCP and scripts read the
    same words. It never names roles, filters or other users.
  - **Arguments.** `resource` and `action` render as the permission's labels. The renderer
    resolves them from the raw pair through the securables' label chains (spec 0032 §12.4).
    `path` renders as sent.
  - **Example —** a `no-grant` refusal of `acme.SalesInvoice` × `Save` reads "It needs “Sales
    invoices: Create and edit”. Ask your administrator to grant it."
- **The `validation` problem.** `Problem_validation` and `Problem_validation_Detail` are ICU `select`s
  on the 422's `scope` (spec 0016 §7.1). `fields` reads "Validation failed" / "Correct the highlighted
  values and try again."; `records` reads "Couldn't complete this" / "Nothing was changed."
- **Reports and dashboards** (specs 0033, 0035), all in Core:
  - actions `Action_Share`, `Action_Publish`, `Action_Transfer`;
  - kinds `Core_ReportKind_List`, `Core_ReportKind_Summary`, `Core_ReportKind_Pivot`,
    `Core_ReportKind_Chart`, an enum's values as every other's;
  - share access `Core_ShareAccess_View`, `Core_ShareAccess_Edit`;
  - the codes `Report.*`, `Sharing.*` and `Dashboard.*`;
  - notifications `Notification_core_report_shared`, `Notification_core_dashboard_shared`;
  - synonyms `Core_Report_Synonyms`, `Core_Dashboard_Synonyms`;
  - default titles, filled per content slot in that slot's language (spec 0033 §2.1, spec 0035):
    `Core_Report_DefaultTitle` "{entity} – {kind, select, List {list} Summary {summary} Pivot
    {pivot} other {chart}}", where `entity` is the root's plural label, and
    `Core_Dashboard_DefaultTitle` "Untitled dashboard";
  - the export job `Core_Job_ExportReport` (spec 0019 §12.2).
- **Value sets** (§7.7), in Core: `Calendar_<code>` ("Gregorian", "Umm al-Qura", "Ethiopian") and
  `Region_<code>`, the region names generated from CLDR into each shipped language's `Strings`
  and refreshed with the catalogue, so the server and the SPA show the same name.
- **Pipeline codes** (spec 0015), in Core, among them `Validation.ValueNotInSet`,
  `Query.UnknownNamedFilter` and `Query.ArithmeticFailed`. A confirmation key's message is its key
  by the same `.` → `_` mapping, in the declaring feature's `Strings` (spec 0015 §7.5).

`Strings` is the shared base name: everything in it also reaches the SPA through the string pack
(§10.4). Text the SPA never renders — an email subject or body, a document footer — goes in a
second file per assembly, `Resources/ServerStrings.resx` with its own marker class `ServerStrings`,
which the pack never reads. An author in doubt uses `Strings`: over-sharing costs bytes,
under-sharing costs the SPA a fallback to server-rendered text.

Author conventions, carried in the `Strings` markers' documentation and the distribution template:
`{count, plural, …}` for counts; `{gender, select, female {…} male {…} other {…}}` with `other`
mandatory; named arguments only, no positional `{0}`.

### 10.2 `IcuStringLocalizerFactory`

`AddTellma` registers `IcuStringLocalizerFactory` (`Tellma.Core.Localization`) as the process's
`IStringLocalizerFactory`, decorating the framework's `ResourceManagerStringLocalizerFactory`, so
every localizer in the process — `IStringLocalizer<T>` and `Create(baseName, location)` alike —
renders through ICU MessageFormat (plural, select, selectordinal, nesting). Values without `{`
skip the parser. One shared `MessageFormatter` (`useCache: true`, culture passed per call): the
pattern cache is lock-free and patterns come from resources only, so it is bounded by the resource
count. **Calendar-aware dates**: the formatter is constructed with a `CustomValueFormatter` whose
`TryFormatDate`/`TryFormatTime` delegate to the `ICalendarSystem` and display zone of
`LocalizationScope.Current` (below), else of the current request (`DateOnly`, `DateTime` as
tenant-local, `DateTimeOffset` converted) and whose `TryFormatNumber` keeps the built-in behaviour,
so `{d, date, short|medium|long|full}` works in every calendar — `medium` and `long`, which the
library itself rejects, are supplied by the hook. A malformed pattern renders the raw value and
logs `MessageFormatMalformed(baseName, key)` once per key; it never fails the request.

```csharp
// Tellma.Core.Abstractions.Localization
public static class LocalizationScope
{
    // Until the result is disposed, ICU formatting (dates and times in the context's calendar and
    // zone) and resource lookup (the context's language) on this async flow use `context` instead
    // of the request's.
    public static IDisposable Enter(LocalizationContext context);
    public static LocalizationContext? Current { get; }
}
```

Every localizer likewise looks up and formats a resource in the scope's `Culture` when
`LocalizationScope.Current` is set, else in `CurrentUICulture`, so the parent chain of §10.3 starts
from the scope's culture. The scope is async-local: it flows into awaited calls but not into a
concurrent flow, and disposing it restores the scope it replaced, so scopes nest. Code that renders
text for someone other than the caller enters a scope with that person's `LocalizationContext`,
negotiated from their stored preferences and the tenant's settings (§9.2): spec 0021 §2.4's
renderer for each recipient of a notification delivery job, and spec 0018 §3.3's welcome email
for the invitee.

A localizer takes a resource's named arguments from the `arguments` of `IStringLocalizer`'s indexer,
which holds at most one object: an `IReadOnlyDictionary<string, object?>`, the platform's
message-argument shape, or any other object whose public properties name the arguments, such as an
anonymous type. An empty array formats with no arguments. Arguments are never positional (§10.1), so
a second object is a programming error that throws `ArgumentException`.

### 10.3 Two fallback chains

*Resources:* the request culture's parent chain to the neutral English resource (`ar-SA → ar →
neutral`), walked by the framework's hub-and-spoke `ResourceManager`; **no tenant-primary hop**. A
key absent everywhere returns the key text and counts `tellma.localization.missing` (tag
`culture`, the offered set) once per key per culture per process. The neutral `.resx` is English by
construction, which is how "an English string must always be supplied" is enforced.

*Content:* the reader's slot → slot 1 (`Name3 ?? Name1`, `Name2 ?? Name1`), on null alone: §7.5's rule,
applied by the client for display, by Queryex where a text reads `Name`, and by the server wherever it
renders a name.

### 10.4 The string pack

```csharp
// Tellma.Core.Abstractions.Localization
public sealed record StringPack(string Language, string Version, ReadOnlyMemory<byte> Json);   // pre-serialised UTF-8; a flat object, resx keys verbatim

public interface IStringPackProvider                    // singleton; composed at startup, one pack per offered language
{
    StringPack? Get(string language);                   // null for a language outside the offered set
}
```

When the composition is realised, `StringPackComposer` (`Tellma.Core.Localization`) builds one
pack per language of `ILanguageCatalog.Offered`. For every assembly that declares a composed
feature (spec 0011) — Core, each pack, the distribution — it enumerates that culture's own resource
set (the neutral set for `en`) and merges the entries into one flat JSON object, resx keys
verbatim. It keeps each merged dictionary in memory as well, and `LabelProvider` resolves every
label against them (§7.6).

- **Conflicts.** A key declared by two assemblies is a `CompositionProblem` (spec 0011).
- **Version.** `Version` is `DeploymentVersions.DistributionVersion`.
- **Delivery.** Spec 0024's emit writes one pack per offered language into the client bundle (spec
  0024 §3.2); no route serves packs.

The SPA is the reader. Inside a tenant its language switch offers the tenant's content languages
plus the active language, and the tenantless shell offers the offered languages (spec 0024 §7.1);
each is offered (§7.3), so each has a pack. The SPA loads the active language's pack and the
English one from its bundle and merges the server keys at the root of its dictionary for that
language, beside its own strings.

The SPA renders every server-originated text itself:

- **Codes.** A validation `code` becomes the key by the `.` → `_` mapping of §10.1, and a problem
  `code` its `Problem_` key. The response's `arguments` are the ICU parameters, raw values the SPA
  formats in the active calendar.
- **Labels.** A label key (`<Schema>_<Entity>_<Property>`, `Setting_<key>`,
  `NotificationType_<key>`) is looked up as is, and `arguments.property` is resolved to its
  `<Schema>_<Entity>_<Property>` key the same way.
- **Fallback.** A key the pack lacks falls through to the English pack, then to the
  server-rendered `message` the response also carries (spec 0016).
- **Language switch.** No response the SPA caches carries culture-dependent text, so switching the
  UI language re-renders labels, messages and multilingual content in place, with no request and
  no cache invalidation.

Server-side rendering — `ILabelProvider`, the rendered `message` — remains for Excel, MCP, email
and every client without a pack.

## 11. Telemetry and configuration

Meter `Tellma.Core`; constants in `Tellma.Core.Abstractions.Caching.CacheTelemetryNames` and
`Tellma.Core.Abstractions.Localization.LocalizationTelemetryNames` (each with `MeterName`).

```csharp
public static class CacheTelemetryNames
{
    public const string MeterName = "Tellma.Core";
    public const string Requests = "tellma.cache.requests";
    public const string LoadDuration = "tellma.cache.load.duration";
    public const string Entries = "tellma.cache.entries";
    public const string Size = "tellma.cache.size";
    public const string Limit = "tellma.cache.limit";
    public const string Evictions = "tellma.cache.evictions";
    public const string Bumps = "tellma.versiontags.bumps";
    public const string Stale = "tellma.versiontags.stale";
    public const string Missing = "tellma.versiontags.missing";
    public const string InvalidEntries = "tellma.settings.entries.invalid";
    public const string KindTag = "cache.kind";
    public const string OutcomeTag = "cache.outcome";
    public const string ReasonTag = "cache.reason";
    public const string TagKindTag = "tag.kind";
    public const string StalePhaseTag = "stale.phase";
}

public static class LocalizationTelemetryNames
{
    public const string MeterName = "Tellma.Core";
    public const string Missing = "tellma.localization.missing";
    public const string HeadersRejected = "tellma.localization.headers.rejected";
    public const string CultureTag = "culture";
    public const string HeaderTag = "header";
}
```

| Instrument | Kind | Unit | Tags (closed sets) |
|---|---|---|---|
| `tellma.cache.requests` | counter | `{request}` | `cache.kind` ∈ settings, preferences, permissions, entities; `cache.outcome` ∈ hit, miss, stale, oversized, uncached |
| `tellma.cache.load.duration` | histogram | `s` | `cache.kind` |
| `tellma.cache.entries` | observable gauge | `{entry}` | `cache.kind` |
| `tellma.cache.size` | observable gauge | `{unit}` | `cache.kind` |
| `tellma.cache.limit` | observable gauge | `{unit}` | `cache.kind` |
| `tellma.cache.evictions` | counter | `{entry}` | `cache.kind`; `cache.reason` ∈ capacity, replaced, removed, age (`Set` with `aged`, §3.1) |
| `tellma.versiontags.bumps` | counter | `{bump}` | `tag.kind` ∈ settings, permissions, entities, entity, other, user |
| `tellma.versiontags.stale` | counter | `{event}` | `stale.phase` ∈ read-rerun, write-guard, exhausted |
| `tellma.versiontags.missing` | counter | `{name}` | `tag.kind` |
| `tellma.settings.entries.invalid` | counter | `{entry}` | none |
| `tellma.localization.missing` | counter | `{lookup}` | `culture` |
| `tellma.localization.headers.rejected` | counter | `{header}` | `header` ∈ accept-language, calendar, time-zone |

`tellma.cache.size` and `tellma.cache.limit` share the kind's unit, so a fill ratio, and a thrash
alert — capacity evictions rising while misses rise at the limit — are telemetry-only queries. No
tenant, user, entity-name or key-name tag anywhere; those are structured log properties. Structured
events (level): `VersionTagRowMissing(name)` Warning once per name per process;
`CacheableEntityOverflow(entity, rows, maxRows)` Warning once per type per process;
`StaleVersionTagRetry(names)` Information; `SettingsEntryUndeclared(key)` Warning;
`SettingsEntryInvalid(key)` Warning; `SettingsSecretUnreadable(key)` Critical;
`SettingsValueUnresolvable(column, value)` Critical; `MissingResourceString(baseName, key, culture)`
Warning once; `MessageFormatMalformed(baseName, key)` Warning once;
`TenantDatabaseMismatch(expected, actual)` Critical. No event carries a setting value. Alert queries
live under `infra/monitoring/` and are cross-checked by the existing name test.

**Configuration.** `Tellma:Cache` → `CacheOptions` (§3.1), validated by `core.options`: every limit
≥ 1, `EntityMaxRowsDefault ≤ EntityMaxRowsCeiling`. Nothing else is configurable: the language
list, its regions and the calendars are code because they are facts about what the distribution
ships, not about where it runs.

## 12. Testing

Test projects mirror `src/`; nothing here talks to a third party, so there is no `Live=true`
suite.

**`test/core/Tellma.Core.Tests`** (PR tier, hermetic, cross-platform):

- **Catalogue invariants**: unique symbols; every code a predefined culture; every catalogue pair
  of §7.2 resolves with `predefinedOnly: true`, on Ubuntu and on Windows; its negotiated culture
  accepts `GregorianCalendar` and formats with Latin digits only (`ar-SA` → "1,234,567.89"), its name is
  the pair, and every pinned field reads alike on both; the day-first numeric dates of `om` and `ti` and
  the `%` of `ar-SA` and `ar-SO`; the generator reproduces the pinned data;
  `Formats` and `IsRegionOffered` for a declared region, a catalogue default and an unknown code;
  a language added with `AddLanguage` answers both from the formats it was given, is listed by `All`,
  and is refused as an offered language without a `Tellma.Core` satellite.
- **Negotiation table**: headers × preferences × tenant for language, region, calendar and display
  zone; each region step (header, `PreferredRegion`, tenant `Region`, `DefaultRegion`), with a
  region not offered with the language skipped (`en-SA` → `en-GB`); extension stripping
  (`ar-SA-u-ca-islamic-umalqura → ar-SA`, the calendar taken from the header only;
  `ar-SA-u-nu-arab → ar-SA`); an invalid header ignored and counted; `ContentLanguageIndex`
  derivation; a `MessageLanguage` setting the culture while `ContentLanguageIndex` follows the
  header's; a `MessageCalendar` outside the tenant's pair taken as the calendar.
- **Calendars**: Ethiopian conformance vectors (Appendix A) and round trips against the Julian day
  number; `ICalendarSystem` golden strings per calendar × style × culture; the tabular extension before
  AH 1318 and after AH 1500, the 29-day Muharram 1501 and equality with `islamic-tbla` from Safar 1501
  among its vectors; a date before an epoch as `yyyy-MM-dd gc`, which `TryParse` refuses; `TryParse`
  inverts `Format(…, Short)`; the `core.CalendarMonths` seed
  equals `UmAlQuraCalendar`'s months AH 1318–1500, contiguous and non-overlapping.
- **ICU**: plural categories for `ar` and `am`; gender select; malformed pattern → raw value;
  `{d, date, medium}` in every calendar; both fallback chains; `CoreStrings` addressing from a
  test assembly; named arguments from a dictionary and from an anonymous type, and a second argument
  object refused with `ArgumentException`.
- **Localization scope**: inside `LocalizationScope.Enter` a localizer resolves and formats in the
  scope's culture and `{d, date, medium}` renders in its calendar and display zone; disposal
  restores the outer scope, then the request's context; a concurrent flow never sees the scope.
- **String pack**: one pack per offered language, keys verbatim, the neutral set for `en`; a key
  declared by two assemblies refused; `ServerStrings` entries absent; the emitted files are spec
  0024's to pin.
- **Client metadata**: `SettingsClientAssetContributor` writes the four sections of §1.2 for a
  composition with two categories, a grouped key and an enum key; categories in the page's order, groups
  per §5.3, `DescriptionKey` only where the resource exists; each language with its default
  region, offered regions and native digits.
- **Labels**: every chain of §7.6, including navigations, collections and actions, and each
  key-resolving twin; a slot of a multilingual group resolves the group's key, and carries a suffix only
  under several languages; a `CreatedBy` navigation resolves `CreatedById`; `null` when no key
  exists; an entity declared in one assembly whose keys ship in another composed assembly's
  `Strings` resolving server-side in Arabic and English, to the key its twin returns.
- **Resource audit**: every key of each composed assembly's neutral `Strings.resx` and
  `ServerStrings.resx` passes one of three rules, and an orphan fails the test, as does a satellite
  key absent from its neutral file:
  - **Derived by convention from the composed model:** entity, plural, property, navigation,
    collection and action labels, create and action-field labels (§10.1), the labels of read-only roots
    and of their columns, enum values, `Setting_` (with `_Description`), `SettingCategory_`
    (`SettingCategory_general` always), `SettingGroup_`, `Securable_`, `Feature_`, the `Action_` key of
    every platform action, `Notification_`, `NotificationType_`, `NotificationChannel_`, `JobHandler_`,
    each coded report's title, description and parameter label keys, `Calendar_` codes and months,
    `Region_`, and the four `Distribution_` keys of §10.1.
  - **A code literal:** a kebab-case problem code under `src/` accepts `Problem_<code>` and its
    `_Detail`, and a `QX####` literal accepts `Queryex_QX####`.
  - **The key itself,** verbatim or in its dotted form, as a string literal under `src/`, or in the
    TypeScript of `client/projects/` outside `*.spec.ts`.

  A key shipped ahead of the feature that reads it is listed as pending, and a listed key that is no
  longer an orphan fails the test too. The audit is `test/shared/Tellma.Testing.Resources` (§1.1),
  run here over Core and by each pack's and distribution's own suite over its own assemblies
  (spec 0018's reference stacks first).
- **`VersionedCache`**: tag mismatch is a miss; one loader under 64 concurrent callers of one tag, and
  a second loader for a caller holding a newer tag; a faulted loader retried; a cancelled loader failing
  no caller that joined it; bounds and eviction; `Uncached`, nothing stored, when the loader's
  prelude returns no row for the kind's name; every key begins with the tenant id; the loader runs
  on the handle it is passed; `Peek(key, isCurrent)` returns the entry only when the predicate
  accepts it.
- **Wire tags**: `ToWire` form; the **DTO shape snapshot paired with `FormatVersion`** for
  `TenantSettingsForClient`, `CachedEntitySet` and spec 0016's `MeResult`.
- **Setting keys**: grammar, uniqueness, type-set, default (a `Secret` key's non-null default among
  them), `JsonTypeInfo` and `References` rules as composition problems; a stated group winning over
  the derived one, an invalid stated group refused, and category order (§5.3); `Get<T>` defaults,
  invalid stored values, `Validate` codes; a `Secret` value protected on save, unprotected on
  `Get<T>`, read as the default under another purpose and never present in the client view or the
  details view; category securables, `Read` and `Save`.
- **Version-tag registry**: attribute resolution to names and rules; the fixed preference-table
  rules; hand-written `entity:` names rejected; `[Cacheable]` startup checks.
- **`[Multilingual]`**: slot discovery, label suffixes per shape, schema gating over spec 0012's
  fixture model; the reader's slot from an open `LocalizationScope`, from the request and with no reader,
  held to the shape; the fallback on null alone.
- **Value sets**: the four core sets' values, order and labels; `core.TimeZone` equal to
  `QueryexTimeZones.Ids`, its `Aliases` to `QueryexTimeZones.Aliases`, and `Asia/Calcutta` saved as
  the tenant zone refused with `Settings.TimeZoneUnknown`; `ValueLabel` and its twin for a key, a
  literal and an unknown value; each startup gate of §7.7; the `core.time-zones` warning against a
  host lacking a zone (a fake resolver).
- **Settings patch**: field-mask merge semantics, every code of §6.5, the gated-slot nulling, a blank
  name stored as null.

**`test/core/Tellma.Core.IntegrationTests`** (`Category=Integration`; LocalDB on Windows,
Testcontainers on Linux; spec 0012's fixture database, whose shared project
`test/shared/Tellma.Testing.Entities` gains a `[Cacheable(MaxRows = 50)]` fixture entity
`fixture.Lookups` for this suite):

- **End-to-end bump**: saving the fixture cacheable entity moves `entity:fixture.Lookup` and
  `entities` and leaves `settings` untouched; a membership save bumps only that user's
  `PermissionsTag`; a raw statement with `SqlOptions.UserIds` bumps the named users; a bump naming
  an unseeded row raises `VersionTag.Missing` as a 500; a delete whose key action reaches a table with a
  user-level rule bumps the users of the rows it reaches; after the commit (a recording
  `IClientEventPublisher`) each row of §2.5's `cache.changed` table publishes as stated, and after a
  commit only the probe proved, each bumped user-level column publishes to the tenant group.
- **Guard and policies**: the guard raises `50412` on a moved tag and the runner re-runs once;
  a concurrent bump under `REPEATABLEREAD` waits for the persist; two writers of one tag row
  serialise on the exclusive lock with no deadlock, and so do a settings save and a role save, a
  settings save and a write of the saver's stamp, two self-writes of one user on the stamp
  row and two `refresh-caches`; a lock-only row is held to the commit and never compared, while an
  expectation of `VersionTag.None` is; `refresh-caches` answers the new tenant tags in the response header;
  the prelude heads every batch after the schema guard and the tag-then-rows ordering holds under a
  concurrent bump; `Rerun` and `Refresh` behave per §2.6, including a `settings` bump from a second
  instance that fails a validate batch's guard with the fresh rows in that round trip while a read
  batch is served.
- **Write audit**: change tracking is enabled on every fixture table; the executor in test mode
  compares `CHANGETABLE(CHANGES …)` since the batch's start with the declared write set after
  every batch and fails the test on any undeclared write.
- **Round trips**: `SqlConnection.RetrieveStatistics()` asserts §2.10 (1 warm read, 2 warm save,
  +1 cold tenant read).
- **Settings**: history rows for `Settings`/`SettingEntries` writes and none for tag bumps; the
  `TenantId` guard fails closed; the placeholder is accepted only in a `System` scope; the
  provisioning step completes it, with a seeded tenant's languages and calendars; `save` under a
  stale typed-row or entry stamp is a 409, an entries-only save neither reads nor checks the typed
  row, a concurrent first write of one key is a 409 and not `Unique`, and `Override` skips every
  stamp check; `save` answers a `SettingsTag` equal to the response header's `settings` tag;
  `Region` and `Digits` round-trip through `save`, the cold load and both views; a
  language change bumps `permissions` and every `entity:*` name and switches the schema shape; a
  recomposed `save` decides its grants again for the fresh user; a `Name1` change mirrors into
  the catalog after the commit and a failing mirror is logged, not surfaced; `refresh-caches` moves
  every row and both columns; `details` and `save` by a member holding no settings grant answer
  `403`; `details` holds only the categories the caller holds `Read` on, with the related rows of
  every `References` key and a deleted target's id left bare; `General` carrying its audit columns
  and `EntryStamps` one stamp per stored row; a save's `Details` carrying the stamps of unlisted
  rows too, and both cached views after it equal to a cold load's.
- **Migrator**: seeding of `core.VersionTags` on every `migrate`; the wholesale bump after a run
  that applied a migration or a provisioning step, and none after a run that applied neither; a
  new registry name gets its row on the next run.
- **Isolation**: two tenant databases sharing user ids and subjects never see each other's cache
  entries.

Both suites run on every PR on Windows and Linux (spec 0011 §10).

## 13. Definition of done

- **Projects**: the additions to `Tellma.Core.Abstractions`, `Tellma.Core`, `Tellma.Core.Migrator`,
  `test/core/Tellma.Core.Tests` and `test/core/Tellma.Core.IntegrationTests`, and the new
  `test/shared/Tellma.Testing.Resources`, of §1.1 — each project README updated for its new
  folders, XML docs on every member, building and testing on Windows and Linux under
  warnings-as-errors, wired into `Tellma.slnx`.
- **Behavior**: the tags, statements, policies, wire form and seed of §2 and the executor
  obligations they impose, pinned by the integration suite; the cache of §3 and the cacheable
  mechanism of §4, pinned by both suites; the settings tables, keys, views, load, guard,
  provisioning step and service of §5–§6; the languages and their formats, shape and labels of
  §7; the calendars of §8, `core.CalendarMonths` included; negotiation and the context of §9;
  resources, ICU and the string pack of §10; the client metadata sections of §1.2 — all
  implemented and pinned by the suites of §12, green in CI.
- **Observability**: every instrument and structured event of §11 emitted and asserted at least
  once in the suites; the alert queries under `infra/monitoring/` name only instruments that
  exist.
- **CI**: the PR tier runs the unit and integration suites on both operating systems.
- **Docs**: ARCHITECTURE.md updated where this spec touches it — the per-dimension contents row
  (calendars `gc`/`uq`/`et` implemented and registered by Core, server-side `.resx` satellites
  shipping with the owning package, Locale packs keeping number-to-words and client assets, the
  string pack carrying the shared strings to the SPA, regional formats (region and digits) being
  Core's, from CLDR, and never a Locale pack's); the guiding-principles caching row (a private
  bounded `MemoryCache` per kind validated by version tags, no `HybridCache`, output caching only
  for anonymous tenant-independent GETs); and the
  spec-pointers row (calendar codes land with this spec, not with the Locale packs). Public XML
  docs and error messages reference no `docs/` paths, per repo rule.
- **Not in scope of done**: the executor, emitter and analyzers that emit this spec's statements
  (spec 0012); the connect prologue, `UserProfile`, `UserAccess` and `core.UserPreferences` (spec
  0014); the pipeline's dependency declarations, re-run and preprocessing (spec 0015); routes,
  headers and problem mapping (spec 0016); the hub that delivers `cache.changed` and the publisher's
  default (spec 0021); the `'uq'` emission (spec 0010 Part F); the client metadata emit and the
  settings page (specs 0024, 0032); Locale packs.

## Decisions record

The load-bearing decisions, where not already evident above:

1. **Tags in a non-temporal key-value table, application-generated Guids** — a tag on a temporal
   or concurrency-stamped row writes history and moves the stamp on bookkeeping; an app-generated
   Guid is restore-safe and lets the writer stamp its own cache without a read-back (§2.1, §2.3).
2. **The executor bumps, from declarations** — the only component that knows every table a round
   trip writes is the executor; a service that never bumps cannot forget to (§2.4, §2.5).
3. **Prelude first, cold loads after, bump last before `COMMIT`** — the ordering is what makes a
   racing bump convergent instead of stale-forever (§2.5).
4. **Two-level permission tags** — per-user precision for the frequent membership edit, one
   tenant-wide recompute for the rare role edit, no member fan-out inside a role save (§2.1).
5. **Per-purpose mismatch policies** — permissions re-run always, because rows must never leave
   under moved permissions; settings and lists refresh on reads, where staleness is harmless, and
   re-run on validate and persist batches, where a validator must never decide under an input that
   moved (§2.6).
6. **One lock per expected tag row, in name order and in its final mode: shared on the rows the batch
   reads, exclusive on the rows it bumps, every tag row before a stamp row** — closes the revocation
   race and the settings race at the cost of one bounded wait for the writers of those rows and the
   saves queued behind a pending bump. No lock converts and every batch locks in one order, so tag rows
   never deadlock; two batches that each write the other caller's stamp row remain a retried victim
   (spec 0012) (§2.5).
7. **`UPDATE`-only bump with `VersionTag.Missing`; migrator-only seed** — a self-healing insert
   would race across instances for no gain; a missing row degrades reads to uncacheable, never to
   stale, and fails a write that bumps it as a deployment defect (§2.5, §2.8).
8. **Format version as a per-DTO constant pinned by a shape test** — folding the build identity
   into every tag would invalidate every client cache on every deploy (§2.7).
9. **A private bounded `MemoryCache` per kind, not `HybridCache`** — `HybridCache` serializes
   every write, shares the DI cache, and cannot validate its stamps against a database value
   (§3).
10. **`[Cacheable]` requires an unfiltered `Read` at startup** — a shared list cannot honour a
    row-level filter, so the rule is enforced by construction, not per request (§4.2).
11. **Typed row = read by the platform on the request path; everything else is a declared
    entry** — catalogue validation needs columns; packs cannot add columns to a Core entity
    (§5.1).
12. **`SettingKey<T>` declared once as a static field and registered in one line** — one grammar,
    one registry, one label convention, two securables per category, zero settings-page code
    (§5.3–§5.5).
13. **`TenantId` as a routing guard, never a filter; `0` accepted only in a `System` scope** —
    the database is the tenant; the guard catches misrouting and lets provisioning complete the
    placeholder (§5.7).
14. **A field-masked patch on the wire, an emitter save inside** — merge patch cannot express
    "clear"; JSON Patch mutates in place; the emitter gives audit, concurrency, history and the
    bump for free (§6.3).
15. **Content languages and request culture are separate axes; the culture is not restricted to
    the tenant's languages** — an English auditor at an Amharic tenant reads English chrome over
    Amharic content (§7.3, §9.2).
16. **The Queryex schema keyed by `MultilingualShape`, three per process** — per-tenant schemas
    would multiply the engine's caches by the tenant count for no semantic difference (§7.4).
17. **Calendars implemented in Core, rendered by platform code** — no Ethiopic calendar exists in
    .NET, a custom `Calendar` cannot be assigned to `DateTimeFormatInfo`, and `-u-ca-` cultures are
    a trap; Locale packs do not exist yet (§8).
18. **The tenant zone binds `today()`; the display zone only formats** — a client must not move a
    security predicate (§9.1).
19. **`Accept-Language` above the stored preference; invalid headers ignored** — the SPA sets the
    header deliberately; a stale browser must not lock a user out (§9.2).
20. **Resources fall back through culture parents to English, never to the tenant primary** — a
    Spanish-UI user with a missing string should see English, not Arabic (§10.3).
21. **`.resx` plus an ICU factory decorator** — the framework's fallback chain and satellite
    packaging with one dependency, wired in one place for every localizer in the process (§10.2).
22. **One catalogue, two renderers** — the shared `.resx` strings reach the SPA as a string pack
    and every server-originated text is a key plus raw arguments, so a language switch is client
    state and no cached response carries culture-dependent text (§10.4).
23. **`Secret` settings protected at rest under a tenant-scoped purpose, unprotected on first
    `Get<T>`** — the row, its history and any clone hold ciphertext only; a restore under another
    tenant or key ring reads as unset, the safe failure; no process that never reads a secret
    needs the key ring (§5.3).
24. **`details` serves the editor under per-category `Read`; `settings/client` stays member-wide
    and value-only** — related entities belong to an uncached read, where a referenced name can
    change without moving the settings tag (§6.2).
25. **One expected stamp per stored row, not per category** — two administrators editing
    different keys of one tab never conflict, and an entries-only save never touches the typed row
    (§6.3).
26. **`cache.changed` carries the new wire tag, and user-level bumps reach their users** — a tab
    that already holds the tag skips the refresh, and an idle tab learns of a membership or
    preference change without a request (§2.5).
27. **The wholesale bump only after a run that changed the database** — a deployment that changes
    no data costs browsers no refetch (§2.8).
28. **Setting descriptors and string packs are emitted with the client, not served** — the settings
    tabs and every label render before any request, and the bundle and its strings are one
    version (§1.2, §10.4).
29. **`core.CalendarMonths` as a seeded table** — Umm al-Qura is tabular, so the engine joins a
    month table rather than computing months in SQL, and the lookup stays a one-row seek (§8.2).
30. **Region is its own axis, beside the language** — a user preference wins over a tenant
    default, which wins over the distribution's per-language default, and digits work the same
    way. One distribution can host a KSA tenant and a UAE tenant, and Saudi users can keep Saudi
    weeks with Latin digits. The alternative, a regioned `PreferredLanguage`, mixed the strings a
    user reads with the formats they read them in (§7.2, §9.2).
31. **Value sets: named enums over strings, built at build time, the zone set taken from Queryex**
    — labels live where every surface reads them, not in one page's field components; the stored
    value stays a plain code; deriving the zones from the engine's table means a picked zone
    always compiles and no second list can drift (§7.7).
32. **A setting key may state its group** — a key name is a stored identifier, so renaming it to
    move a card would orphan every tenant's row; derivation stays the default (§5.3).
33. **`details` and the save result read the typed row and every entry with its stamp in their own
    batch; the cache holds neither** — the editor needs one stamp per stored row and the typed
    row's audit columns, a value and its stamp must come from one read, and widening the cache for
    one page would weigh on every request (§6.2, §6.3).
34. **Labels resolve against the merged string-pack dictionaries, never one assembly's
    resources** — entities live in Abstractions assemblies while `Strings` ships in runtime ones,
    the collision check gives every key one owner, and the server then reads the same keys the SPA
    does (§7.6, §10.4).
35. **The `permissions` kind peeks with a predicate** — its validity is two tags, which a single-tag
    `Peek` cannot express; a composite tag would hide which tag moved (§3.1).

## Review flags

1. **Private `MemoryCache` versus `HybridCache` (§3).** Chosen: a private bounded `MemoryCache`
   per kind behind `VersionedCache`. Alternative: `HybridCache`, which arrives with stampede
   protection and an L2 story. Flips if a distributed L2 becomes a requirement; the `VersionedCache`
   surface can be re-implemented over it without touching consumers.
2. **Two-level permission tags (§2.1; cross-cutting S3).** Chosen: tenant `permissions` plus the
   user's `PermissionsTag`. Alternative: the tenant tag only, which makes every membership edit
   force every active user to recompute once. Flips if the user-level bump rule proves costly in
   the emitter or membership edits turn out rare.
3. **Format version as a constant plus a shape test (§2.7).** Alternative: fold the deployment's
   build identity into every wire tag — zero discipline, one refetch of every client cache per
   deploy. Flips if shape drift without a bump ever ships despite the test.
4. **Sealing `Settings` (§5.1).** Alternative: allow a distribution leaf with typed, indexed
   tenant columns other tables reference, exposed on the client view as a JSON bag. A
   `References` key covers the unconstrained case (§5.3). Flips on the first distribution that
   needs a referenced tenant-wide FK setting.
5. **Calendars in Core versus Locale packs (§8.2).** Alternative: `Tellma.Locale.Sa` and
   `Tellma.Locale.Et` now, referenced per distribution. Flips when Locale packs exist and carry
   enough else to justify the references.
6. **Umm al-Qura outside AH 1318 to 1500 (§8.2).** Chosen: the tabular Hijri approximation.
   Alternative: reject the date with a diagnostic. Flips if a tenant reports a wrong rendered
   date rather than a refused one.
7. **Server text always uses Latin digits (§9.2).** Chosen: the negotiated `CultureInfo` carries
   Latin-digit formats, so a `Native` user reads Latin digits in emails and MCP. Alternative:
   substitute native digits after formatting. Flips if `Native` users object to Latin digits in
   server text.
8. **`Tellma-Time-Zone` display header shipped now (§9.2; cross-cutting S15).** Alternative: the
   tenant zone as the only zone this release, adding the header later. Flips if the header's
   precedence over the stored preference confuses scheduled-export output.
9. **`Accept-Language` above the stored preference (§9.2).** Alternative: preference first, which
   protects a user whose browser sends an unexpected OS language to a non-SPA endpoint. Flips if
   a second browser client that cannot set the header appears.
10. **Resources never fall back to the tenant primary (§10.3).** Alternative: the chain request
    culture → tenant primary → English. Flips if tenants ship translations the distribution does
    not, which the resource model does not allow today.
11. **No age limit on any kind (§3.2).** Chosen: the tag is the only channel; `refresh-caches` and
    the migrator's wholesale bump repair out-of-band writes, and spec 0014's `PermissionsMaxAge`
    stands alone as the security backstop. Alternative: a bounded age per kind, which reloads
    lists the SPA would still cache under the unmoved tag. Flips if scripted writes to reference
    tables go unnoticed in production.
12. **`XLOCK` on the tag rows a batch bumps, `UPDLOCK` on the caller's stamp row when the batch writes
    it, `REPEATABLEREAD` on the rest (§2.5).** Alternative: shared locks everywhere, accepting a
    deadlock-and-retry between two writers of one row (two role saves), as spec 0012 accepts for its
    concurrency guard. Flips if the exclusive lock's serialisation of concurrent writers of one
    cacheable table shows up under load.
13. **Explicit `SettingKeys(typeof(…))` registration (§5.3).** Alternative: manifest or reflection
    discovery. Flips when the manifest generator exists.
14. **`core.UserPreferences`, not `UserSettings` (settled; §2.1).** The opaque bag owned by spec
    0014 keeps "preferences" as the person's word and "settings" as the tenant's; symmetry with
    `Settings` lost.
15. **Tenant-level keys only; the person's preferences are the opaque bag (§5.3; cross-cutting
    S24).** Alternative: declared `SettingKey<T>` user-scope keys with validation and labels. Flips
    if the administrator-written keys of spec 0014 (`nav.pinned`) ever need a schema.
16. **Locks on the tag rows inside the persist transaction (§2.5; cross-cutting S26).**
    Alternative: an unlocked re-check leaving a race with a concurrent revocation. Flips if the
    waits on the tag rows measurably delay permission or settings writers under load.
17. **Packs declare no language support (§7.3; cross-cutting S35).** Alternative: a pack-level
    `SupportedLanguages` declaration with a startup warning. Flips when a compliance pack ships
    strings for a strict subset and silent English fallback is unacceptable.
18. **`SqlOptions.UserIds` names the users a raw statement's bump affects (§2.5; cross-cutting
    S37).** Alternative: derive nothing from raw SQL and bump every user's column. Flips if the
    startup gate cannot reliably detect raw writes to user-level tables.
19. **`refresh-caches` bumps both user-level columns of every user (§6.4).** Alternative: tenant
    rows only, matching the migrator's wholesale bump. Flips if the cold path for every user after
    an admin refresh proves disruptive on large tenants.
20. **A `core.settings` provisioning step completing a `HasData` placeholder with `TenantId = 0`
    (§5.7).** Alternative: no placeholder — the step inserts the row, and the loader has no
    special case. Flips if a `System`-scope acceptance of `TenantId = 0` is judged too wide a
    hole in the guard.
21. **Entry categories written verbatim into the securable resource (`core.Settings.gl`) (§5.5).**
    Alternative: PascalCase the segment (`core.Settings.Gl`) to match `core.Settings.General`.
    Cosmetic under case-insensitive comparison; flips on a naming-consistency preference.
22. **The SPA renders server codes and labels from the string pack; the server still renders
    `message` for every other reader (§10.4).** Alternative: server-rendered text only,
    re-fetched on a language switch, or every text carried in all offered languages. Flips if the
    pack's size or the drift between the two ICU renderers (calendar-aware dates) proves costly.
23. **`core.CalendarMonths` ends at AH 1500 (§8.2).** Chosen: the months `UmAlQuraCalendar`
    converts exactly, so a `'uq'` result outside them is absent. Alternative: extend the table with
    the tabular months formatting uses outside them (§8.2). Flips if a tenant
    reports on dates before 1900-04-30 or after 2077-11-16.
24. **Offered regions are every .NET pair, frozen in code (§7.2).** Alternative: a short market
    list per language, or the host's ICU at startup. Flips if users get lost among 104 English
    regions, or a host's ICU lacks a pair.

## Appendix A — Ethiopian calendar conformance vectors

Gregorian → Ethiopian `(Year, Month, Day)`; the suite of §12 pins these and their inverses. Each
row is ICU's `ethiopic` calendar (`Intl.DateTimeFormat`), the source of spec 0010 §F.19's vector
file, so the server, the Queryex SQL and the client agree.

| Gregorian | Ethiopian |
|---|---|
| 1752-09-14 | 1745-01-06 |
| 1900-01-01 | 1892-04-23 |
| 1971-09-11 | 1963-13-06 |
| 2000-01-01 | 1992-04-22 |
| 2007-09-12 | 2000-01-01 |
| 2011-09-11 | 2003-13-06 |
| 2015-09-12 | 2008-01-01 |
| 2019-09-11 | 2011-13-06 |
| 2020-01-01 | 2012-04-22 |
| 2024-09-11 | 2017-01-01 |
| 2026-09-04 | 2018-12-29 |
| 2500-01-01 | 2492-04-19 |

Leap rule: an Ethiopian year `y` has 366 days when `y % 4 == 3` (Pagume has 6 days). From March
1900 to February 2100, New Year falls on Gregorian 11 September, or on 12 September when the Ethiopian
year that has just ended was a leap year (1 Meskerem 2092 is 2099-09-12, although 2100 is not a
Gregorian leap year). Each Gregorian century year not divisible by 400 moves it a day later:
1 Meskerem 1745 is 1752-09-09 and 1 Meskerem 2492 is 2499-09-15.

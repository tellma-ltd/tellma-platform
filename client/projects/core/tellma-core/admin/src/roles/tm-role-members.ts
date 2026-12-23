// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, effect, inject, type Signal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TmDisplayNames, TmEntities, type TmJson, type TmJsonObject, TmLocalization, TmPermissions, TmUrls } from '@tellma/core';
import { TM_NOW, ɵtmControlSize } from '@tellma/core-ui';
import { TmAvatar } from '@tellma/core-ui/avatar';
import { type TmBadgeTone, TmBadge } from '@tellma/core-ui/badge';
import { TmGrid, TmGridColumn, TmGridDisplayDef, TmGridEmptyDef } from '@tellma/core-ui/grid';
import { TmSearchField } from '@tellma/core-ui/search-field';
import { injectTmDetails } from '@tellma/core/details';
import { tmSearchNormalize } from '@tellma/core/search-normalize';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { tmMembershipWindowAt, tmMembershipWindowText, tmNextWindowBoundary } from '../users/tm-membership-window';
import { ɵinjectTmMembershipWindowWords } from '../users/tm-membership-window-words';
import { TM_USER_STATE_TONES } from '../users/tm-user-state';

// A role's members (spec 0032 §5.4): the record's `members` extra, the
// memberships that have not ended, current or scheduled, of users the
// reader may see, ordered by name and capped at 500 rows. A read-only grid
// lists each member's avatar and name, linked to the user's page, then
// Email, the invitation state, Active, the window's Period, as the user
// page words it, and Notes. A search box filters the rows on the client
// once there are more than 20; a line says when the list is cut at the
// cap. A public role lists no one, since it applies to every active user;
// a reader who may not read users sees a line saying so.

/** The members list's English strings, under `tm.admin.roles.memberList`: this chunk registers them, so no other carries them. */
export const TM_ROLE_MEMBERS_STRINGS_EN = {
  capped: 'Showing the first {n} members.',
  search: 'Search members',
  add: "Add a role to a user from the user's page.",
  hidden: "You can't see this role's members.",
  none: 'This role has no members.',
  noMatch: 'No members match.',
};

/** The extra the list reads. */
const MEMBERS = 'members';

/** The most rows the server returns; a list this long may be cut short. */
const MEMBERS_CAP = 500;

/** The rows from which the search box shows. */
const SEARCH_FROM = 21;

/** The fewest body rows the frame shows. */
const MIN_ROWS = 4;

/** The most body rows the frame shows before the grid scrolls inside. */
const MAX_ROWS = 12;

/** The longest wait a timer takes; a boundary further out is waited for in steps. */
const LONGEST_WAIT = 86_400_000;

/** A member as the grid lists it. */
interface TmRoleMember {
  /** The membership's id. */
  readonly id: number;
  /** The user's id. */
  readonly userId: number | null;
  /** The user's display name. */
  readonly name: string;
  /** The user's email. */
  readonly email: string | null;
  /** The avatar's image, or `null` for the initials. */
  readonly imageSrc: string | null;
  /** The avatar's colour key: the user's. */
  readonly colorKey: string;
  /** The user's page, or `null` when the reader may not open it. */
  readonly href: string | null;
  /** Whether the user is active. */
  readonly isActive: boolean | null;
  /** Where the user is in joining the tenant: `New`, `Invited` or `Joined`. */
  readonly state: string | null;
  /** The window's start. */
  readonly startsAt: string | null;
  /** The window's end. */
  readonly endsAt: string | null;
  /** The notes. */
  readonly notes: string | null;
  /** The name and the email, folded for the search. */
  readonly folded: string;
}

/** The facts of a role the list reads. */
interface TmRoleFacts {
  /** Whether the role applies to every active user. */
  readonly isPublic?: boolean | null;
}

/**
 * A text cell, or `null`.
 *
 * @param value - The cell.
 * @returns The text.
 */
function textOf(value: TmJson | undefined): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * A number cell, or `null`.
 *
 * @param value - The cell.
 * @returns The number.
 */
function numberOf(value: TmJson | undefined): number | null {
  return typeof value === 'number' ? value : null;
}

/**
 * The rows of a query extra, each as an object by its column's name; `null`
 * for a value of another shape.
 *
 * @param extra - The extra's value.
 * @returns The rows.
 */
function rowsOf(extra: TmJson | undefined): readonly Readonly<Record<string, TmJson>>[] | null {
  if (extra === null || typeof extra !== 'object' || Array.isArray(extra)) {
    return null;
  }
  const { columns, rows } = extra as { readonly columns?: unknown; readonly rows?: unknown };
  if (!Array.isArray(columns) || !Array.isArray(rows)) {
    return null;
  }
  const names = (columns as readonly { readonly name?: unknown }[]).map((column) => (typeof column.name === 'string' ? column.name : ''));
  return (rows as readonly unknown[]).filter(Array.isArray).map((cells: readonly TmJson[]) => Object.fromEntries(names.map((name, index) => [name, cells[index] ?? null])));
}

/**
 * Who holds a role, as the role page's Members tab shows them: a read-only
 * grid of the members whose memberships have not ended, with a search box
 * over a long list. It renders in a details layout. Internal: the role tabs
 * load it in a chunk of its own.
 */
@Component({
  selector: 'tm-role-members',
  imports: [RouterLink, TmAvatar, TmBadge, TmGrid, TmGridColumn, TmGridDisplayDef, TmGridEmptyDef, TmSearchField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tm-role-members',
    '[class.tm-role-members--sm]': "size() === 'sm'",
    '[class.tm-role-members--lg]': "size() === 'lg'",
    '[style.--tm-role-members-rows]': 'rows()',
  },
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
      min-inline-size: 0;
    }

    /* The grid's own row heights, by the size the grid draws at. */
    :host(.tm-role-members--sm) {
      --grid-row-height: var(--grid-row-height-sm);
    }

    :host(.tm-role-members--lg) {
      --grid-row-height: var(--grid-row-height-lg);
    }

    /* The frame: the header, the rows shown, the scroller's border and the status band. */
    .tm-role-members__frame {
      box-sizing: border-box;
      /* A grid item of the host's column, so its width is the column's, and the grid scrolls its columns inside it
         rather than widening the tab past a narrow screen's edge. */
      min-inline-size: 0;
      block-size: calc(var(--grid-row-height) * (var(--tm-role-members-rows) + 1) + 2 * var(--border-width) + var(--grid-status-height));
    }

    .tm-role-members__grid {
      display: block;
      block-size: 100%;
    }

    /* The search over the grid, with the room the fields have from the card's edges; the grid runs to them. */
    .tm-role-members__search {
      max-inline-size: 320px;
      margin-block-start: var(--space-3);
      margin-inline-start: var(--space-8);
    }

    /* A member: the avatar, then the name. */
    .tm-role-members__member {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
    }

    .tm-role-members__name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* An ended window cannot show: the extra lists none. A scheduled one is muted with the secondary ink, which still meets AA contrast. */
    .tm-role-members__scheduled {
      color: var(--text-secondary);
    }

    /* The lines under the grid, with the room the fields have from the card's edges, and as much below the last as
       the gap above it. */
    .tm-role-members__line {
      margin: 0;
      padding-inline: var(--space-8);
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    .tm-role-members__line:last-child {
      padding-block-end: var(--space-3);
    }

    /* A line in the grid's place (a public role's, or one whose members the reader may not read): the room a tab
       with no grid has. */
    .tm-role-members__line:only-child {
      padding-block: var(--space-6);
    }

    @container (width < 576px) {
      .tm-role-members__search {
        margin-inline-start: var(--card-body-padding);
      }

      .tm-role-members__line {
        padding-inline: var(--card-body-padding);
      }

      .tm-role-members__line:only-child {
        padding-block: var(--card-body-padding);
      }
    }
  `,
  template: `
    @switch (shown()) {
      @case ('public') {
        <!-- A public role holds every active user, so it lists no one -->
        <p class="tm-role-members__line">{{ publicHint() }}</p>
      }
      @case ('hidden') {
        <!-- The reader may read no user -->
        <p class="tm-role-members__line">{{ hiddenText() }}</p>
      }
      @default {
        @if (members().length >= searchFrom) {
          <!-- A long list's search, by name or email -->
          <tm-search-field class="tm-role-members__search" [ariaLabel]="searchText()" [placeholder]="searchText()" [(value)]="query" />
        }

        <!-- The frame keeps its height -->
        <div class="tm-role-members__frame">
          <tm-grid class="tm-role-members__grid" [gridId]="gridId" [contentKey]="contentKey()" [data]="filtered()" [rowId]="rowId" [readonly]="true" [size]="size()">
            <!-- The member: avatar and name, linked to the user's page -->
            <tm-grid-column key="name" [header]="nameHeader()" [width]="240">
              <ng-container *tmGridDisplay="let value; row as row">
                @let member = memberOf(row);
                <span class="tm-role-members__member">
                  <tm-avatar size="xs" decorative [name]="member.name" [src]="member.imageSrc" [colorKey]="member.colorKey" />
                  @if (member.href; as href) {
                    <a class="tm-role-members__name" [routerLink]="href">{{ member.name }}</a>
                  } @else {
                    <span class="tm-role-members__name">{{ member.name }}</span>
                  }
                </span>
              </ng-container>
            </tm-grid-column>

            <!-- Email -->
            <tm-grid-column key="email" [header]="emailHeader()" [width]="240" />

            <!-- Where the user is in joining the tenant -->
            <tm-grid-column key="state" [header]="stateHeader()" [format]="stateText()" [width]="120">
              <ng-container *tmGridDisplay="let value">
                @if (badgeOf(value); as badge) {
                  <tm-badge [tone]="badge.tone">{{ badge.text }}</tm-badge>
                }
              </ng-container>
            </tm-grid-column>

            <!-- Whether the user is active -->
            <tm-grid-column key="isActive" type="boolean" [header]="activeHeader()" [width]="90" />

            <!-- The window, as the user page words it -->
            <tm-grid-column key="endsAt" [header]="periodHeader()" [format]="period()" [width]="280">
              <span *tmGridDisplay="let value; row as row" [class.tm-role-members__scheduled]="scheduled(row)">{{ period()(value, row) }}</span>
            </tm-grid-column>

            <!-- Notes -->
            <tm-grid-column key="notes" [header]="notesHeader()" [width]="280" />

            <!-- No members, or none the search matches -->
            <span *tmGridEmpty>{{ emptyText() }}</span>
          </tm-grid>
        </div>

        @if (capped()) {
          <!-- The server returns the first 500 by name -->
          <p class="tm-role-members__line">{{ cappedText() }}</p>
        }
        <!-- Memberships are edited on the user's page -->
        <p class="tm-role-members__line">
          <a [routerLink]="usersPage()">{{ addText() }}</a>
        </p>
      }
    }
  `,
})
export class TmRoleMembers {
  readonly #details = injectTmDetails<TmJsonObject>();
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #l10n = inject(TmLocalization);
  readonly #permissions = inject(TmPermissions);
  readonly #urls = inject(TmUrls);
  readonly #now = inject(TM_NOW);

  /** The rows from which the search box shows. */
  protected readonly searchFrom = SEARCH_FROM;

  /** The size the grid draws at: the app's control size, `lg` on a narrow screen. */
  protected readonly size = ɵtmControlSize(signal(undefined));

  /** The grid's id: its scroll and widths are kept for every role's members. */
  protected readonly gridId = 'details:core.Role:members';

  /** The grid's content key: the role's id. */
  protected readonly contentKey = computed(() => this.#details.id() ?? 'new');

  /** The search's text. */
  protected readonly query = signal('');

  /** The body rows the frame shows, set by the read's members so the frame keeps its height while the search narrows them. */
  protected readonly rows = computed(() => Math.min(MAX_ROWS, Math.max(MIN_ROWS, this.members().length)));

  // ---- the words ----

  /** The public role's line. */
  protected readonly publicHint = this.#l10n.ɵtext('tm.admin.roles.publicHint');

  /** The line of a reader who may read no user. */
  protected readonly hiddenText = this.#l10n.ɵtext('tm.admin.roles.memberList.hidden');

  /** The search box's name. */
  protected readonly searchText = this.#l10n.ɵtext('tm.admin.roles.memberList.search');

  /** The link to the users' page. */
  protected readonly addText = this.#l10n.ɵtext('tm.admin.roles.memberList.add');

  /** The Period column's header. */
  protected readonly periodHeader = this.#l10n.ɵtext('tm.admin.memberships.period');

  /** The user entity's property labels. */
  readonly #user = computed(() => (this.#entities.loaded() ? this.#entities.get('core.User') : null));

  /** The Name column's header. */
  protected readonly nameHeader = this.#label('Name');

  /** The Email column's header. */
  protected readonly emailHeader = this.#label('Email');

  /** The State column's header. */
  protected readonly stateHeader = this.#label('State');

  /** The Active column's header. */
  protected readonly activeHeader = this.#label('IsActive');

  /** The Notes column's header, the membership's. */
  protected readonly notesHeader = computed(() => (this.#entities.loaded() ? this.#entities.get('core.RoleMembership').property('Notes')?.label() : undefined) ?? 'Notes');

  /** The users' page, where memberships are edited. */
  protected readonly usersPage = computed(() => this.#urls.search('core.User'));

  // ---- the rows ----

  /** What the tab shows: the public line, the hidden line, or the list. */
  protected readonly shown = computed<'public' | 'hidden' | 'list'>(() => {
    const entity = this.#details.entity() as TmRoleFacts | undefined;
    if (entity?.isPublic === true) {
      return 'public';
    }
    // A stored role read without the extra: the server left it out, as it does for a reader who may read no user.
    return entity !== undefined && this.#details.id() !== null && !Object.hasOwn(this.#details.extras(), MEMBERS) ? 'hidden' : 'list';
  });

  /** The members, from the extra. */
  protected readonly members = computed<readonly TmRoleMember[]>(() => {
    const rows = rowsOf(this.#details.extras()[MEMBERS]) ?? [];
    const image = this.#user()?.property('Image')?.blob?.kind ?? null;
    const opens = this.#permissions.allows('core.User', 'details')();
    return rows.map((row) => {
      const userId = numberOf(row['UserId']);
      const name = this.#names.of('core.User', { id: userId, name1: textOf(row['User.Name1']), name2: textOf(row['User.Name2']), name3: textOf(row['User.Name3']) })();
      const email = textOf(row['User.Email']);
      const imageId = numberOf(row['User.ImageId']);
      return {
        id: numberOf(row['Id']) ?? 0,
        userId,
        name,
        email,
        imageSrc: image !== null && imageId !== null ? this.#urls.blob(image, imageId) : null,
        colorKey: `core.User:${String(userId)}`,
        href: opens && userId !== null ? this.#urls.target('core.User', userId) : null,
        isActive: typeof row['User.IsActive'] === 'boolean' ? row['User.IsActive'] : null,
        state: textOf(row['User.State']),
        startsAt: textOf(row['StartsAt']),
        endsAt: textOf(row['EndsAt']),
        notes: textOf(row['Notes']),
        folded: tmSearchNormalize(`${name} ${email ?? ''}`),
      };
    });
  });

  /** The members the search matches: every word of the query, in the name or the email. */
  protected readonly filtered = computed<readonly TmRoleMember[]>(() => {
    const members = this.members();
    const words = tmSearchNormalize(this.query()).split(/\s+/u).filter((word) => word !== '');
    return words.length === 0 || members.length < SEARCH_FROM ? members : members.filter((member) => words.every((word) => member.folded.includes(word)));
  });

  /** Whether the list may be cut at the cap. */
  protected readonly capped = computed(() => this.members().length >= MEMBERS_CAP);

  /** The cap's line. */
  protected readonly cappedText = computed(() => this.#l10n.ɵtext('tm.admin.roles.memberList.capped', { n: MEMBERS_CAP })());

  /** The empty grid's text: no members, or none matching the search. */
  protected readonly emptyText = computed(() => this.#l10n.ɵtext(this.members().length === 0 ? 'tm.admin.roles.memberList.none' : 'tm.admin.roles.memberList.noMatch')());

  /** A State cell's text, as copy and find read it. */
  protected readonly stateText = computed(() => {
    this.#l10n.language();
    return (value: unknown): string => this.badgeOf(value)?.text ?? '';
  });

  /** Bumped at each boundary among the rows, when some window changes standing. */
  readonly #boundary = signal(0);

  /** The windows' words. */
  readonly #words = ɵinjectTmMembershipWindowWords();

  /**
   * The Period's words of a row, made anew at each boundary and switch, so
   * every cell draws again. Each call reads the clock as it writes the
   * words: a member who arrives after the function was made may have
   * started after a clock read then, and would read as scheduled until the
   * window's end.
   */
  protected readonly period = computed(() => {
    this.#boundary();
    const words = this.#words();
    return (value: unknown, row: unknown): string => {
      const now = this.#now();
      return tmMembershipWindowText(tmMembershipWindowAt({ startsAt: (row as TmRoleMember).startsAt, endsAt: textOf(value as TmJson) }, now), now, words);
    };
  });

  /** Registers the strings, and re-renders the Period at the next boundary among the rows. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    this.#l10n.ɵregisterStrings('admin.roles.memberList', TM_ROLE_MEMBERS_STRINGS_EN);

    // --- The Period re-renders at the next boundary among the rows ---
    effect((onCleanup) => {
      this.#boundary();
      const now = this.#now();
      const next = tmNextWindowBoundary(this.members(), now);
      if (next !== null) {
        const timer = setTimeout(() => this.#boundary.update((count) => count + 1), Math.min(LONGEST_WAIT, next - now + 1));
        onCleanup(() => clearTimeout(timer));
      }
    });
  }

  /** A row's id. */
  protected readonly rowId = (row: TmRoleMember): number => row.id;

  /**
   * A state's badge.
   *
   * @param value - The state.
   * @returns The badge, or `null` for no state or one the app does not know.
   */
  protected badgeOf(value: unknown): { readonly tone: TmBadgeTone; readonly text: string } | null {
    const tone = typeof value === 'string' ? TM_USER_STATE_TONES[value] : undefined;
    return tone === undefined ? null : { tone, text: this.#l10n.ɵtext(`tm.admin.users.state${String(value)}`)() };
  }

  /**
   * Whether a row's window has not started yet.
   *
   * @param row - The row.
   * @returns Whether it is scheduled.
   */
  protected scheduled(row: unknown): boolean {
    this.#boundary();
    const member = row as TmRoleMember;
    return tmMembershipWindowAt({ startsAt: member.startsAt, endsAt: member.endsAt }, this.#now()).kind === 'scheduled';
  }

  /**
   * A grid row as the member it lists.
   *
   * @param row - The row.
   * @returns The member.
   */
  protected memberOf(row: unknown): TmRoleMember {
    return row as TmRoleMember;
  }

  /**
   * The label signal of a user's property or multilingual group.
   *
   * @param name - The property, such as `Email`, or the group, `Name`.
   * @returns Its label, the name until the metadata has one.
   */
  #label(name: string): Signal<string> {
    return computed(() => (this.#user() ? this.#entities.resolve('core.User', name)?.label() : undefined) ?? name);
  }
}

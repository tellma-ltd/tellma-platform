// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TmLocalization } from '@tellma/core';
import { TmBreakpoints } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon, type TmIconSource } from '@tellma/core-ui/icon';
import { type TmMenuEntry, TmMenu, TmMenuTrigger } from '@tellma/core-ui/menu';
import ChevronDown from 'lucide/dist/esm/icons/chevron-down.mjs';
import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs';

// The nav of a page of sections, which My settings and the tenant's settings
// share (spec 0032 §7.5, §8.1): from md up a column at the inline start, a
// list of links whose current one is `aria-current="page"`; below md a
// full-width button naming the current section, which opens a menu of the
// same links. The page's host carries the global stylesheet's tm-me-frame,
// whose grid lays out the column or the bar, so this element takes no box.
// A section that holds an error shows a dot, and says so in its name.

/** A link of a section nav. */
export interface TmSectionLink {
  /** The link's id, unique within the nav. */
  readonly id: string;
  /** Its name. */
  readonly label: string;
  /** Its icon; none when omitted. */
  readonly icon?: TmIconSource;
  /** Its URL. */
  readonly href: string;
  /** Whether it is the section shown. */
  readonly current?: boolean;
  /** Whether the section holds an error. */
  readonly invalid?: boolean;
  /** What says a link opens in a new tab, such as "(opens in a new tab)"; the app routes the link in place when omitted. */
  readonly newTab?: string;
}

/** Counts the navs, so each caption gets its own id. */
let nextNav = 0;

/**
 * The nav of a page of sections: a captioned column of links from md up, a
 * button that opens a menu of them below it. It sits in an element with the
 * `tm-me-frame` class.
 *
 * @example
 * ```html
 * <tm-section-nav [caption]="title()" [links]="links()" />
 * ```
 */
@Component({
  selector: 'tm-section-nav',
  imports: [RouterLink, TmButton, TmIcon, TmMenu, TmMenuTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The column or the bar is the frame's own grid item. */
    :host {
      display: contents;
    }

    /* The nav: its caption and links in a column that scrolls on its own. */
    .tm-section-nav__nav {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      min-block-size: 0;
      overflow: auto;
    }

    .tm-section-nav__caption {
      margin: 0;
      padding: var(--space-1) var(--space-3);
      color: var(--text-secondary);
      font-size: var(--text-sm);
      font-weight: 600;
    }

    .tm-section-nav__links {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    /* A link: its icon and name on one row, at the size of a tab's label; the current one selected, an external one
       with its arrow at the end. */
    .tm-section-nav__link {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-block-size: var(--space-8);
      padding-inline: var(--space-3);
      border-radius: var(--radius-sm);
      color: var(--text-body);
      font-size: var(--tabs-font-size);
      text-decoration: none;
    }

    .tm-section-nav__link:hover {
      background: var(--surface-hover);
    }

    .tm-section-nav__link[aria-current='page'] {
      background: var(--surface-selected);
      color: var(--text-strong);
      font-weight: 600;
    }

    .tm-section-nav__link:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: calc(-1 * var(--focus-ring-width));
    }

    .tm-section-nav__external {
      margin-inline-start: auto;
      color: var(--text-muted);
      --icon-size: 14px;
    }

    /* The error dot, as a tab's. */
    .tm-section-nav__dot {
      flex: none;
      inline-size: var(--card-dot-size);
      block-size: var(--card-dot-size);
      border-radius: var(--radius-full);
      background: var(--error);
    }

    .tm-section-nav__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* Below md: the menu's button fills the bar. */
    .tm-section-nav__menu-button {
      position: relative;
      inline-size: 100%;
      justify-content: flex-start;
    }

    .tm-section-nav__chevron {
      margin-inline-start: auto;
    }

    @media (forced-colors: active) {
      .tm-section-nav__dot {
        forced-color-adjust: none;
        background: CanvasText;
      }
    }
  `,
  template: `
    @if (wide()) {
      <!-- From md up: the nav, labelled by its caption, a link per section -->
      <nav class="tm-section-nav__nav tm-me-frame__nav" [attr.aria-labelledby]="captionId">
        <h2 class="tm-section-nav__caption" [id]="captionId">{{ caption() }}</h2>
        <ul class="tm-section-nav__links">
          @for (link of links(); track link.id) {
            <li>
              @if (link.newTab; as newTab) {
                <a class="tm-section-nav__link" [href]="link.href" target="_blank" rel="noopener">
                  @if (link.icon; as icon) {
                    <tm-icon [svg]="icon" />
                  }
                  <span>{{ link.label }}<span class="tm-section-nav__hidden"> {{ newTab }}</span></span>
                  <tm-icon class="tm-section-nav__external" [svg]="externalIcon" />
                </a>
              } @else {
                <a class="tm-section-nav__link" [routerLink]="link.href" [attr.aria-current]="link.current ? 'page' : null">
                  @if (link.icon; as icon) {
                    <tm-icon [svg]="icon" />
                  }
                  <span [attr.aria-hidden]="link.invalid ? 'true' : null">{{ link.label }}</span>
                  @if (link.invalid) {
                    <span class="tm-section-nav__hidden">{{ hasErrors(link.label) }}</span>
                    <span class="tm-section-nav__dot" aria-hidden="true"></span>
                  }
                </a>
              }
            </li>
          }
        </ul>
      </nav>
    } @else {
      <!-- Below md: a full-width button naming the section, which opens a menu of the same links -->
      <div class="tm-me-frame__bar">
        <button tmButton type="button" class="tm-section-nav__menu-button" [tmMenuTriggerFor]="menu">
          @if (current()?.icon; as icon) {
            <tm-icon [svg]="icon" />
          }
          <span>{{ current()?.label ?? caption() }}</span>
          @if (invalid()) {
            <!-- Some section holds an error, which its item in the menu names -->
            <span class="tm-section-nav__hidden">{{ hasErrors(caption()) }}</span>
            <span class="tm-section-nav__dot" aria-hidden="true"></span>
          }
          <tm-icon class="tm-section-nav__chevron" [svg]="chevronIcon" />
        </button>
        <tm-menu #menu [items]="items()" [aria-label]="caption()" />
      </div>
    }
  `,
})
export class TmSectionNav {
  readonly #l10n = inject(TmLocalization);
  readonly #router = inject(Router);

  /** The nav's caption, which also names the menu. */
  readonly caption: InputSignal<string> = input.required<string>();

  /** The links, in order. */
  readonly links: InputSignal<readonly TmSectionLink[]> = input.required<readonly TmSectionLink[]>();

  /** Whether the viewport reaches md, where the nav is a column. */
  protected readonly wide = inject(TmBreakpoints).atLeast('md');

  /** The caption's id, which labels the nav. */
  protected readonly captionId = `tm-section-nav-${nextNav++}`;

  /** The arrow that says a link opens in a new tab. */
  protected readonly externalIcon: TmIconSource = { node: ExternalLink, mirrorInRtl: true };

  /** The menu button's chevron. */
  protected readonly chevronIcon: TmIconSource = ChevronDown;

  /** The section shown, or `undefined` for none. */
  protected readonly current = computed(() => this.links().find((link) => link.current));

  /** Whether any section holds an error. */
  protected readonly invalid = computed(() => this.links().some((link) => link.invalid));

  /** The menu's entries below md: the sections' links, routed in place, and a link to a new tab as one. */
  protected readonly items = computed<readonly TmMenuEntry[]>(() =>
    this.links().map((link) => ({
      id: link.id,
      label: link.invalid ? this.hasErrors(link.label) : link.label,
      href: link.href,
      ...(link.icon !== undefined && { icon: link.icon }),
      ...(link.newTab === undefined
        ? { current: link.current ?? false, action: () => void this.#router.navigateByUrl(link.href) }
        : { target: '_blank' as const }),
    })),
  );

  /**
   * A name with its errors told.
   *
   * @param label - The name.
   * @returns "{label}, has errors".
   */
  protected hasErrors(label: string): string {
    return this.#l10n.ɵtext('tm.details.hasErrors', { label })();
  }
}

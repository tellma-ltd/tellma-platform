// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked, type InputSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import Check from 'lucide/dist/esm/icons/check.mjs';
import ImageGlyph from 'lucide/dist/esm/icons/image.mjs';
import {
  TmDisplayName,
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  TmPermissions,
  TmUrls,
  type TmBadgeTones,
  type TmBlobKindPolicy,
  type TmColumnPlan,
  type TmDisplayNameParts,
  type TmId,
  type TmJson,
  type TmJsonObject,
  type TmPathResolution,
  type TmPlanRow,
  type TmPropertyDescriptor,
  type TmValueDescriptor,
} from '@tellma/core';
import { TmAvatar } from '@tellma/core-ui/avatar';
import { TmBadge, type TmBadgeTone } from '@tellma/core-ui/badge';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmImage } from '@tellma/core-ui/image';

import { ɵtmByteSize } from './tm-blob-check';
import { TmFormats, type TmValueStyle } from './tm-formats';
import { ɵtmPlanBlobPath } from './tm-select-plan';

// A typed value in view mode (spec 0029 §12.2's text column): the text
// `TmFormats` gives, and the markup some types take beyond text. An id
// renders its row's display name, a link when the user may open it, with an
// avatar when the entity has an image; an enum value renders its label as
// text, or a badge in its tone when the host passes the tones; an
// image renders a thumbnail, requested only when the blob lists one; a file
// renders its name as a download link; a guid or a time renders mono.
// The avatar and the thumbnail load in `@defer` blocks, on their first use:
// a page whose values show no image (most search grids) never downloads
// them, and a box of the same size holds their place while they load.

/** One related row a value names. */
interface TmValueItem {
  /** The row's display name, as its parts; `null` while it is unknown. */
  readonly parts: TmDisplayNameParts | null;
  /** The row's details page, when the user may open it. */
  readonly href: string | null;
  /** The row's avatar, when the entity has an image. */
  readonly avatar: { readonly name: string; readonly colorKey: string; readonly src: string | null } | null;
}

/** What a value renders as. */
type TmValueView =
  | { readonly kind: 'text'; readonly text: string; readonly mono: boolean; readonly dir: string | null }
  | { readonly kind: 'none'; readonly text: string }
  | { readonly kind: 'badges'; readonly badges: readonly { readonly label: string; readonly tone: TmBadgeTone }[] }
  | { readonly kind: 'flag'; readonly on: boolean; readonly label: string }
  | { readonly kind: 'rows'; readonly items: readonly TmValueItem[] }
  | { readonly kind: 'image'; readonly src: string; readonly alt: string }
  | { readonly kind: 'noImage'; readonly label: string }
  | { readonly kind: 'file'; readonly name: string; readonly href: string; readonly size: string };

/** A blob a value names, with what the value knows of it. */
interface TmBlobRef {
  /** The blob's id. */
  readonly id: number;
  /** The variants the blob has, comma separated; `undefined` when the value does not say. */
  readonly variants?: string;
  /** The file's name, when the value says. */
  readonly fileName?: string;
  /** The file's size in bytes, when the value says; a `long`, so decimal text. */
  readonly size?: string;
}

/** A blob URL is complete as built; the image asks for no size of its own. */
const AS_IS = (src: string): string => src;

/** The width and height of a thumbnail, by surface: a grid's fits inside its smallest row (30px) with room above and below. */
const THUMBNAIL: Readonly<Record<TmValueStyle, number>> = { grid: 24, details: 90 };

/** Whether a value is absent: `null`, `undefined` or empty text. */
function empty(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

/** A wire value as an object, or `null`. */
function objectOf(value: unknown): TmJsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TmJsonObject) : null;
}

/**
 * Renders a typed value in view mode: formatted text, an enum's badge, a
 * related row's display name as a link with its avatar, a thumbnail, or a
 * file's download link. `property` takes a value descriptor, a path
 * resolution, or a select plan's column, whose `value` is then the row.
 *
 * @example
 * ```html
 * <tm-value [property]="customer.property('CreditLimit')!" [value]="record.creditLimit" />
 * <tm-value [property]="column" [value]="row" surface="grid" />
 * ```
 */
@Component({
  selector: 'tm-value',
  imports: [RouterLink, TmAvatar, TmBadge, TmDisplayName, TmIcon, TmImage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-value' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      flex-wrap: wrap;
      min-inline-size: 0;
      /* Centred on the line, not stood on its baseline: in a grid cell, whose line is the row's height, a thumbnail
         on the baseline would hang out of the row's bottom. */
      vertical-align: middle;
    }
    .tm-value__mono {
      font-family: var(--font-mono);
    }
    .tm-value__none {
      color: var(--text-secondary);
    }
    .tm-value__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .tm-value__row {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
    }
    /* The boxes that hold a deferred avatar's or thumbnail's place. */
    .tm-value__avatar-slot {
      display: inline-block;
      inline-size: var(--avatar-size-xs);
      block-size: var(--avatar-size-xs);
    }
    .tm-value__image-slot {
      display: inline-block;
    }
    /* No picture: the picture's box with the image glyph, drawn as an empty tm-image draws it. */
    .tm-value__no-image {
      --icon-size: var(--image-glyph-size);

      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--image-radius);
      background: var(--surface-subtle);
      color: var(--text-muted);
    }
    .tm-value__size {
      color: var(--text-secondary);
      white-space: nowrap;
    }
  `,
  template: `
    @let shown = view();
    @switch (shown.kind) {
      <!-- Formatted text: mono for a guid or a time, a slot in its content direction -->
      @case ('text') {
        <span [class.tm-value__mono]="shown.mono" [attr.dir]="shown.dir">{{ shown.text }}</span>
      }
      @case ('none') {
        <span class="tm-value__none">{{ shown.text }}</span>
      }
      <!-- An enum value, or each value of a list, as a badge in its tone, when the host asks for badges -->
      @case ('badges') {
        @for (badge of shown.badges; track $index) {
          <tm-badge [tone]="badge.tone">{{ badge.label }}</tm-badge>
        }
      }
      <!-- A flag in a grid: a check for yes, nothing visible for no; each named for assistive technology -->
      @case ('flag') {
        @if (shown.on) {
          <tm-icon size="sm" [svg]="checkIcon" [label]="shown.label" />
        } @else {
          <span class="tm-value__hidden">{{ shown.label }}</span>
        }
      }
      <!-- Related rows: avatar, then the display name, a link when the user may open it -->
      @case ('rows') {
        @for (item of shown.items; track $index) {
          <span class="tm-value__row">
            @if (item.avatar; as avatar) {
              @defer (on immediate) {
                <tm-avatar size="xs" decorative [name]="avatar.name" [colorKey]="avatar.colorKey" [src]="avatar.src" />
              } @placeholder {
                <span class="tm-value__avatar-slot" aria-hidden="true"></span>
              }
            }
            @if (item.href; as href) {
              <a [routerLink]="href"><tm-display-name [parts]="item.parts" /></a>
            } @else {
              <tm-display-name [parts]="item.parts" />
            }
          </span>
        }
      }
      <!-- A thumbnail, its box fixed so the layout never moves -->
      @case ('image') {
        @defer (on immediate) {
          <tm-image mode="view" [src]="shown.src" [alt]="shown.alt" [width]="size()" [height]="size()" [srcForSize]="asIs" />
        } @placeholder {
          <span class="tm-value__image-slot" aria-hidden="true" [style.inline-size.px]="size()" [style.block-size.px]="size()"></span>
        }
      }
      <!-- No picture, on a details view: the picture's empty box with the image glyph -->
      @case ('noImage') {
        <span class="tm-value__no-image" role="img" [attr.aria-label]="shown.label" [style.inline-size.px]="size()" [style.block-size.px]="size()">
          <tm-icon [svg]="imageIcon" />
        </span>
      }
      <!-- A file's name, downloading it, and its size when the value says -->
      @case ('file') {
        <a [attr.href]="shown.href" download dir="auto">{{ shown.name }}</a>
        @if (shown.size !== '') {
          <span class="tm-value__size">{{ shown.size }}</span>
        }
      }
    }
  `,
})
export class TmValue {
  readonly #formats = inject(TmFormats);
  readonly #names = inject(TmDisplayNames);
  readonly #entities = inject(TmEntities);
  readonly #permissions = inject(TmPermissions);
  readonly #urls = inject(TmUrls);
  readonly #localization = inject(TmLocalization);

  /** What the value is: its type facts, a path read against an entity, or a select plan's column. */
  readonly property: InputSignal<TmValueDescriptor | TmPathResolution | TmColumnPlan> = input.required<
    TmValueDescriptor | TmPathResolution | TmColumnPlan
  >();

  /** The value as the wire sends it; for a select plan's column, the row. */
  readonly value: InputSignal<unknown> = input<unknown>(null);

  /** The surface: a details view shows "–" for no value and the image itself; a grid shows nothing and a thumbnail. */
  readonly surface: InputSignal<TmValueStyle> = input<TmValueStyle>('details');

  /**
   * An enum's tones by value, such as the entity declaration's `badges` give
   * a state: the value then shows as a badge in its tone, `neutral` for a
   * value the tones do not name. `null`, the default, shows its label as text.
   */
  readonly tones: InputSignal<TmBadgeTones | null> = input<TmBadgeTones | null>(null);

  /** The glyph a flag that is set shows in a grid. */
  protected readonly checkIcon = Check;

  /** The glyph an empty picture shows on a details view, as an empty image box shows it. */
  protected readonly imageIcon = ImageGlyph;

  /** A blob URL as built, for the thumbnail. */
  protected readonly asIs = AS_IS;

  /** The thumbnail's box, in pixels. */
  protected readonly size = computed(() => THUMBNAIL[this.surface()]);

  /** The ids whose display names are unknown, fetched in the background. */
  readonly #unknown = computed(() => {
    const view = this.view();
    return view.kind === 'rows' && view.items.some((item) => item.parts === null) ? this.#target() : null;
  });

  /** What the value renders as. */
  protected readonly view = computed<TmValueView>(() => {
    const property = this.property();
    const value = this.value();
    const style = this.surface();

    // --- A plan's column: the row's cell, read by the column ---
    if ('orderBy' in property) {
      return this.#columnView(property, value as TmPlanRow, style);
    }

    // --- A path: what its end names ---
    if ('end' in property) {
      const { end } = property;
      switch (end.kind) {
        case 'value':
          return this.#valueView(value, end.property, style);
        case 'text':
          return this.#valueView(value, end.slots[0]!, style);
        case 'navigation':
          return this.#rowsView(end.navigation.target, value, style);
        case 'image':
        case 'file':
          return this.#blobView(end.kind, end.policy, this.#blob(value), property.label(), style);
      }
    }

    // --- Type facts alone ---
    const blob = (property as Partial<TmPropertyDescriptor>).blob;
    if (blob !== undefined) {
      return this.#blobView(blob.image === null ? 'file' : 'image', blob, this.#blob(value), '', style);
    }
    return this.#valueView(value, property, style);
  });

  constructor() {
    // A related row shown by id alone is named once its display name is read.
    effect(() => {
      const unknown = this.#unknown();
      if (unknown !== null) {
        untracked(() => this.#names.resolve(unknown.entity, unknown.ids));
      }
    });
  }

  /** The related entity and the ids the value names, for the background read. */
  readonly #target = computed(() => {
    const property = this.property();
    const value = this.value();
    let entity: string | undefined;
    let ids: readonly unknown[];
    if ('orderBy' in property) {
      entity = property.descriptor?.target;
      ids = [property.value(value as TmPlanRow)];
    } else if ('end' in property) {
      entity = property.end.kind === 'navigation' ? property.end.navigation.target : undefined;
      ids = Array.isArray(value) ? value : [value];
    } else {
      entity = property.target;
      ids = Array.isArray(value) ? value : [value];
    }
    const named = ids.filter((id): id is TmId => typeof id === 'number' || typeof id === 'string');
    return entity === undefined ? null : { entity, ids: named };
  });

  /**
   * A plan's cell.
   *
   * @param column - The column.
   * @param row - The row.
   * @param style - The surface.
   * @returns The view.
   */
  #columnView(column: TmColumnPlan, row: TmPlanRow, style: TmValueStyle): TmValueView {
    const value = column.value(row);
    switch (column.kind) {
      case 'navigation': {
        const target = column.descriptor?.target;
        if (target === undefined || empty(value)) {
          return this.#none(style);
        }
        return { kind: 'rows', items: [this.#item(target, value as TmId, this.#formats.ɵrelated(column, row))] };
      }
      case 'image':
      case 'file': {
        const path = ɵtmPlanBlobPath(column);
        const end = column.resolution?.end;
        if (empty(value) || path === undefined || (end?.kind !== 'image' && end?.kind !== 'file')) {
          return this.#none(style);
        }
        const blob: TmBlobRef = {
          id: Number(value),
          variants: String(row.get(`${path}.Variants`) ?? ''),
          ...(column.kind === 'file' && { fileName: String(row.get(`${path}.FileName`) ?? '') }),
        };
        return this.#blobView(column.kind, end.policy, blob, column.label(), style);
      }
      case 'text': {
        const text = this.#formats.cell(column, row);
        return text === '' ? this.#none(style) : { kind: 'text', text, mono: false, dir: 'auto' };
      }
      default:
        return column.descriptor === null
          ? { kind: 'text', text: this.#formats.cell(column, row), mono: false, dir: 'auto' }
          : this.#valueView(value, column.descriptor, style);
    }
  }

  /**
   * A value by its type facts.
   *
   * @param value - The value.
   * @param of - Its type facts.
   * @param style - The surface.
   * @returns The view.
   */
  #valueView(value: unknown, of: TmValueDescriptor & { readonly contentDir?: string }, style: TmValueStyle): TmValueView {
    if (empty(value) || (Array.isArray(value) && value.length === 0)) {
      return this.#none(style);
    }
    if (of.target !== undefined) {
      return this.#rowsView(of.target, value, style);
    }
    if (of.type === 'bool' && style === 'grid' && !Array.isArray(value)) {
      return { kind: 'flag', on: value === true, label: this.#formats.text(value, of, style) };
    }
    // An enum is its label as text, a list of them a localized list, unless the host gives the tones of a badge.
    const tones = this.tones();
    if (of.type === 'enum' && tones !== null) {
      const item = { ...of, array: undefined };
      return {
        kind: 'badges',
        badges: (Array.isArray(value) ? value : [value]).map((element) => ({
          label: this.#formats.text(element, item, style),
          tone: (typeof element === 'string' ? tones[element] : undefined) ?? 'neutral',
        })),
      };
    }
    // Text takes the app's direction, whatever its own language, as its editor does; other values (a number, a
    // date) resolve their own, so a minus or a unit stays on its side.
    return {
      kind: 'text',
      text: this.#formats.text(value, of, style),
      mono: of.type === 'guid' || of.type === 'time',
      dir: of.type === 'string' ? null : 'auto',
    };
  }

  /**
   * Related rows: by id, or as wire rows a details read returned.
   *
   * @param entity - The related entity.
   * @param value - An id, a wire row, or a list of either.
   * @param style - The surface.
   * @returns The view.
   */
  #rowsView(entity: string, value: unknown, style: TmValueStyle): TmValueView {
    const descriptor = this.#entities.loaded() ? this.#entities.get(entity) : null;
    const keyJson = descriptor?.property(descriptor.key.property)?.json ?? 'id';
    const items = (Array.isArray(value) ? value : [value])
      .filter((element) => !empty(element))
      .map((element) => {
        const row = objectOf(element);
        return this.#item(entity, (row ? row[keyJson] : element) as TmId, row);
      });
    return items.length === 0 ? this.#none(style) : { kind: 'rows', items };
  }

  /**
   * One related row: its name, link and avatar. A user who reads only some
   * of the entity's rows gets a link once the row's name is known: its page
   * would answer "not found" for a row the filter hides.
   *
   * @param entity - The related entity.
   * @param id - The row's id.
   * @param row - The row as a wire object, when the value carries it.
   * @returns The item.
   */
  #item(entity: string, id: TmId, row: TmJsonObject | null): TmValueItem {
    const parts = row ? this.#names.parts(entity, row)() : this.#names.labelParts(entity, id)();
    const descriptor = this.#entities.loaded() ? this.#entities.get(entity) : null;
    // A row of its key alone is named as an unknown one is: "#7".
    const key = descriptor?.property(descriptor.key.property)?.json ?? 'id';
    const hidden =
      row === null && this.#permissions.filtered(entity, 'Read')() && (parts === null || parts.name === this.#names.parts(entity, { [key]: id })().name);
    const href = !hidden && this.#permissions.allows(entity, 'details')() ? this.#urls.target(entity, id) : null;

    // --- The avatar, for an entity whose related projection carries an image ---
    let avatar: TmValueItem['avatar'] = null;
    const image = descriptor?.relatedSelect
      .map((name) => descriptor.property(name))
      .find((property) => property?.blob?.image !== null && property?.blob !== undefined);
    if (descriptor && image) {
      const imageId = row?.[image.json];
      avatar = {
        name: parts ? (parts.prefix === null ? parts.name : `${parts.prefix} - ${parts.name}`) : '',
        colorKey: `${descriptor.name}:${String(id)}`,
        src: typeof imageId === 'number' ? this.#urls.blob(image.blob!.kind, imageId) : null,
      };
    }
    return { parts, href, avatar };
  }

  /**
   * A blob: a thumbnail, or a file's download link.
   *
   * @param kind - Whether the blob is an image or a file.
   * @param policy - Its kind's policy.
   * @param blob - The blob, or `null` for none.
   * @param alt - The image's text alternative.
   * @param style - The surface.
   * @returns The view.
   */
  #blobView(kind: 'image' | 'file', policy: TmBlobKindPolicy, blob: TmBlobRef | null, alt: string, style: TmValueStyle): TmValueView {
    if (blob === null) {
      // A details view shows no picture as the picture's box, so the field keeps its shape and says what is missing.
      return kind === 'image' && style === 'details' ? { kind: 'noImage', label: this.#localization.ɵtext('tm.value.noImage')() } : this.#none(style);
    }
    if (kind === 'image') {
      // A grid cell asks for the thumbnail, and only when the blob lists it. A details view asks for the image
      // itself: its box is larger than a small kind's thumbnail on a dense screen (an avatar's is 96 pixels, the box
      // 90 CSS pixels, 135 device pixels at 1.5×), and the image editor that Edit shows loads the same image.
      const thumb =
        style === 'grid' && policy.thumbnail && (blob.variants ?? '').split(',').some((variant) => variant.trim() === 'thumb');
      return { kind: 'image', src: this.#urls.blob(policy.kind, blob.id, thumb ? { variant: 'thumb' } : undefined), alt };
    }
    return {
      kind: 'file',
      name: blob.fileName || this.#localization.ɵtext('tm.value.file')(),
      href: this.#urls.blob(policy.kind, blob.id, { download: true }),
      size: blob.size === undefined ? '' : ɵtmByteSize(blob.size, this.#localization.locale()),
    };
  }

  /**
   * The blob a value names: an id, or a blob's wire row.
   *
   * @param value - The value.
   * @returns The blob, or `null` for none.
   */
  #blob(value: unknown): TmBlobRef | null {
    const row = objectOf(value);
    const id = row ? row['id'] : value;
    if (typeof id !== 'number' && !(typeof id === 'string' && /^\d+$/.test(id))) {
      return null;
    }
    const text = (member: string): string | undefined => {
      const cell: TmJson | undefined = row?.[member];
      return typeof cell === 'string' ? cell : undefined;
    };
    const variants = text('variants');
    const fileName = text('fileName');
    const size: TmJson | undefined = row?.['size'];
    return {
      id: Number(id),
      ...(variants !== undefined && { variants }),
      ...(fileName !== undefined && { fileName }),
      ...((typeof size === 'string' || typeof size === 'number') && { size: String(size) }),
    };
  }

  /**
   * No value: empty in a grid, "–" in a details view.
   *
   * @param style - The surface.
   * @returns The view.
   */
  #none(style: TmValueStyle): TmValueView {
    return { kind: 'none', text: style === 'grid' ? '' : this.#formats.text(null, { type: 'string', nullable: true }, 'details') };
  }
}

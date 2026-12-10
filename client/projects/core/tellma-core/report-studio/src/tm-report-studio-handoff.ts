// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Injectable } from '@angular/core';
import type { TmReportDocument, TmReportKind, TmReportResult } from '@tellma/core';

// Spec 0034 §12.1: the first save keeps the workspace. The details host
// remembers its snapshot under the edit route's key, so the edit studio
// reads nothing; the create studio leaves its own state here, keyed by the
// new report's id, and the edit studio takes it once as it mounts, its
// preview held, so it runs nothing either.

/** Where a studio's two collapsible columns stand. Internal. */
export interface ɵTmStudioRails {
  /** Whether the fields column is collapsed to its rail. */
  readonly fields: boolean;
  /** Whether the definition column is collapsed to its rail. */
  readonly definition: boolean;
}

/** A create studio's workspace, which the edit studio of the report it saved takes over. Internal. */
export interface ɵTmStudioHandoffEntry {
  /** The panel's width, as the splitter holds it; `null` for the default. */
  readonly splitter: number | null;
  /** The rails. */
  readonly rails: ɵTmStudioRails;
  /** Whether the preview runs as the definition changes. */
  readonly autoPreview: boolean;
  /** Each report type's document blocks, as the session kept them, the saved type's among them. */
  readonly kindTerms: Readonly<Partial<Record<TmReportKind, TmReportDocument>>>;
  /** The parameter cards' settings for names no expression holds any more, by name. */
  readonly parameterCards: Readonly<Record<string, unknown>>;
  /** The open item, as its list and index, or `null`. */
  readonly openItem: { readonly list: string; readonly index: number } | null;
  /** The preview's last result, which the edit studio holds; `undefined` when none ran. */
  readonly preview: TmReportResult | undefined;
}

/**
 * Hands a create studio's workspace to the edit studio its first save lands
 * on: one entry, keyed by the new report's id, taken once. Internal.
 */
@Injectable({ providedIn: 'root' })
export class ɵTmReportStudioHandoff {
  /** The one entry, with the id of the report it belongs to. */
  #entry: { readonly id: number; readonly entry: ɵTmStudioHandoffEntry } | null = null;

  /**
   * Leaves a workspace for the report a create saved, replacing any other.
   *
   * @param id - The new report's id.
   * @param entry - The workspace.
   */
  put(id: number, entry: ɵTmStudioHandoffEntry): void {
    this.#entry = { id, entry };
  }

  /**
   * Takes the workspace left for a report, once.
   *
   * @param id - The report's id.
   * @returns The workspace, or `null` when none was left for it.
   */
  take(id: number): ɵTmStudioHandoffEntry | null {
    const held = this.#entry;
    if (held === null || held.id !== id) {
      return null;
    }
    this.#entry = null;
    return held.entry;
  }
}

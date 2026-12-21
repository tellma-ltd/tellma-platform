// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type {
  TmEntitiesChunk,
  TmEntitySummary,
  TmEnumMetadata,
  TmEntityMetadata,
} from '@tellma/core';

import chunk from '../fixtures/entity-model/entities-chunk.json';
import summaries from '../fixtures/entity-model/core-entities.json';
import gl from '../fixtures/entity-model/gl-entities.json';

// The server's own client entity model for its Acme-like test model: the
// Entities chunk and the Core chunk's summaries the emit writes, recorded by
// the server's suite. A test of the entity registry, the display names or
// the permissions reads the same shapes the server sends, twins, blobs,
// child entities and actions included.
//
// The test model's tree, `test.Center`, is its own, under a test-only key.
// The suite also records what the platform writes for the real general
// ledger module beside it, `gl-entities.json`: a spec of the module's own
// centers, or of a distribution that patches them, asks for it, and the
// module's entities then take the test tree's place, whose route segment
// they share.

/** The recorded entity model: the Core chunk's summaries and the Entities chunk. */
export interface TmTestEntities {
  /** The summaries, as the Core chunk's `entities` carries them. */
  readonly summaries: readonly TmEntitySummary[];
  /** The Entities chunk. */
  readonly chunk: TmEntitiesChunk;
}

/** What {@link tmTestEntities} records beside the test model's own entities. */
export interface TmTestEntitiesOptions {
  /**
   * Whether the real general ledger module's entities and enums, as the
   * server writes them, replace the test model's own tree, `test.Center`.
   * False when omitted.
   */
  readonly gl?: boolean;
}

/** The general ledger module's recording: its summaries, entities and enums, each under `gl.`. */
interface GlRecording {
  /** The summaries, as the Core chunk carries them. */
  readonly summaries: readonly TmEntitySummary[];
  /** The entities, as the Entities chunk carries them. */
  readonly entities: readonly TmEntityMetadata[];
  /** The named enums, as the Entities chunk carries them. */
  readonly enums: readonly TmEnumMetadata[];
}

/** The name of the test model's own tree, which the module's centers replace. */
const TEST_TREE = 'test.';

/**
 * Orders items by name, as the server orders the chunks' entities and enums.
 *
 * @param items - The items.
 * @returns A new array, ordered.
 */
function byName<T extends { readonly name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Whether an item is not the test feature's: the test model's tree and its enum.
 *
 * @param item - The summary, entity or enum.
 * @returns Whether its name is outside the test feature.
 */
function notTest(item: { readonly name: string }): boolean {
  return !item.name.startsWith(TEST_TREE);
}

/**
 * The server's recorded entity model, a fresh copy on every call so a test
 * may patch it.
 *
 * @param options - Whether the real general ledger module joins it.
 * @returns The summaries and the Entities chunk.
 *
 * @example
 * ```ts
 * const { summaries, chunk } = tmTestEntities();
 * const metadata = tmTestMetadata({ entities: summaries });
 *
 * // A spec of the general ledger module's own centers:
 * const { summaries: withGl, chunk: glChunk } = tmTestEntities({ gl: true });
 * ```
 */
export function tmTestEntities(options: TmTestEntitiesOptions = {}): TmTestEntities {
  const recorded = {
    summaries: summaries as unknown as readonly TmEntitySummary[],
    chunk: chunk as unknown as TmEntitiesChunk,
  };
  if (options.gl !== true) {
    return structuredClone(recorded);
  }
  // --- The module's recording in the test tree's place, each list in the server's name order ---
  const module = gl as unknown as GlRecording;
  return structuredClone({
    summaries: byName([...recorded.summaries.filter(notTest), ...module.summaries]),
    chunk: {
      ...recorded.chunk,
      entities: byName([...recorded.chunk.entities.filter(notTest), ...module.entities]),
      enums: byName([...recorded.chunk.enums.filter(notTest), ...module.enums]),
    },
  });
}

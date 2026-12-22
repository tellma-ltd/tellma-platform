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

// The server's own client entity model for its Acme-like test model: the
// Entities chunk and the Core chunk's summaries the emit writes, recorded by
// the server's suite. A test of the entity registry, the display names or
// the permissions reads the same shapes the server sends, twins, blobs,
// child entities and actions included.
//
// The test model's tree, `test.Center`, is its own, under a test-only key. A
// pack records its own entities the same way and exports them from its
// testing entry point; a spec hands them over, and they join the model here.
// The kit names no pack: a recording says itself what it takes the place of.

/** The recorded entity model: the Core chunk's summaries and the Entities chunk. */
export interface TmTestEntities {
  /** The summaries, as the Core chunk's `entities` carries them. */
  readonly summaries: readonly TmEntitySummary[];
  /** The Entities chunk. */
  readonly chunk: TmEntitiesChunk;
}

/**
 * A pack's entities and enums as the server writes them, which a pack's
 * testing entry point exports for {@link tmTestEntities}.
 */
export interface TmTestEntityRecording {
  /** The entities' summaries, as the Core chunk's `entities` carries them. */
  readonly summaries: readonly TmEntitySummary[];
  /** The entities, as the Entities chunk carries them. */
  readonly entities: readonly TmEntityMetadata[];
  /** The named enums, as the Entities chunk carries them. */
  readonly enums: readonly TmEnumMetadata[];
  /**
   * The names of the entities and enums the recording takes the place of,
   * such as a test entity whose route segment it needs. None when omitted: a
   * name or a segment the model already has is then an error.
   */
  readonly replaces?: readonly string[];
}

/** What {@link tmTestEntities} returns beside the test model's own entities. */
export interface TmTestEntitiesOptions {
  /** The recordings that join the test model, in turn, so a later one may replace an earlier one's items. None when omitted. */
  readonly recordings?: readonly TmTestEntityRecording[];
}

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
 * What stops a list from holding its items: two of one name, or two on one
 * route segment. Both are read ignoring case, as the entity registry reads
 * them.
 *
 * @param what - What an item is, for the message.
 * @param items - The items.
 * @returns One line per conflict.
 */
function conflicts(
  what: string,
  items: readonly { readonly name: string; readonly segment?: string | null }[],
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const segments = new Map<string, string>();
  for (const { name, segment } of items) {
    // An item of a name already seen has its segment too, which is no second conflict.
    if (seen.has(name.toLowerCase())) {
      found.push(`two ${what} are named '${name}'`);
      continue;
    }
    seen.add(name.toLowerCase());
    if (typeof segment === 'string') {
      const holder = segments.get(segment.toLowerCase());
      if (holder !== undefined) {
        found.push(`the ${what} '${holder}' and '${name}' share the route segment '${segment}'`);
      }
      segments.set(segment.toLowerCase(), name);
    }
  }
  return found;
}

/**
 * Puts a recording in the model: what it replaces leaves, and its items join.
 *
 * @param model - The model so far.
 * @param recording - The recording.
 * @returns The model with the recording, each list in the server's name order.
 * @throws When the recording replaces a name the model lacks, or when two
 * items then share a name or a route segment.
 */
function join(model: TmTestEntities, recording: TmTestEntityRecording): TmTestEntities {
  const replaced = new Set(recording.replaces);
  const held = new Set(
    [...model.summaries, ...model.chunk.entities, ...model.chunk.enums].map((item) => item.name),
  );
  const merge = <T extends { readonly name: string }>(
    items: readonly T[],
    recorded: readonly T[],
  ): T[] => byName([...items.filter((item) => !replaced.has(item.name)), ...recorded]);
  const summaries = merge(model.summaries, recording.summaries);
  const entities = merge(model.chunk.entities, recording.entities);
  const enums = merge(model.chunk.enums, recording.enums);

  // --- A name that replaces nothing is a stale or misspelled choice; a shared name or segment is one not made ---
  const problems = [
    ...[...replaced]
      .filter((name) => !held.has(name))
      .map((name) => `the model has no '${name}' to replace`),
    ...conflicts('entity summaries', summaries),
    ...conflicts('entities', entities),
    ...conflicts('enums', enums),
  ];
  if (problems.length > 0) {
    throw new Error(
      `tmTestEntities: a recording does not fit the test model: ${problems.join('; ')}. A recording lists the entities and enums it takes the place of in 'replaces'.`,
    );
  }
  return { summaries, chunk: { ...model.chunk, entities, enums } };
}

/**
 * The server's recorded entity model, a fresh copy on every call so a test
 * may patch it.
 *
 * @param options - The recordings that join it.
 * @returns The summaries and the Entities chunk.
 * @throws When a recording does not fit the model: a name or a route segment
 * is already taken, or a name it replaces is not there.
 *
 * @example
 * ```ts
 * const { summaries, chunk } = tmTestEntities();
 * const metadata = tmTestMetadata({ entities: summaries });
 *
 * // A spec over a pack's entities, which the pack's testing entry point records:
 * const withPack = tmTestEntities({ recordings: [tmGlRecording()] });
 * ```
 */
export function tmTestEntities(options: TmTestEntitiesOptions = {}): TmTestEntities {
  const recorded: TmTestEntities = {
    summaries: summaries as unknown as readonly TmEntitySummary[],
    chunk: chunk as unknown as TmEntitiesChunk,
  };
  return structuredClone((options.recordings ?? []).reduce(join, recorded));
}

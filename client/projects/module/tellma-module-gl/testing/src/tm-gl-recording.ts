// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmTestEntityRecording } from '@tellma/core-testing';

import recorded from '../fixtures/gl-entities.json';

// What the server writes for the real general ledger module beside the
// platform alone, recorded by the server's suite. A spec of the module's own
// centers, or of a distribution that patches them, puts it in the test
// model, so it reads the shapes the server sends and never a stand-in.

/**
 * What the module's entities take the place of in the test model: its own
 * tree of centers, whose route segment the module's centers have, and that
 * tree's enum.
 */
const REPLACES: readonly string[] = ['test.Center', 'test.CenterType'];

/**
 * The general ledger module's recorded entities and enums, for
 * `tmTestEntities()`. They take the place of the test model's own tree of
 * centers, `test.Center`, whose `centers` route segment they share. Every
 * call returns a fresh copy, so a test may patch it.
 *
 * @returns The recording.
 *
 * @example
 * ```ts
 * const { summaries, chunk } = tmTestEntities({ recordings: [tmGlRecording()] });
 * const metadata = tmTestMetadata({ entities: summaries });
 * ```
 */
export function tmGlRecording(): TmTestEntityRecording {
  return structuredClone({ ...(recorded as unknown as TmTestEntityRecording), replaces: REPLACES });
}

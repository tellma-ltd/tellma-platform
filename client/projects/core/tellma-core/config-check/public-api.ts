/**
 * Public API Surface of @tellma/core/config-check — the check of an app's
 * configuration against the client metadata, and of one entity declaration
 * against the Entities chunk.
 *
 * The build runs it in Node after the metadata emit, and the app runs it at
 * startup in development; a production app never loads it.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { tmCheckAppConfig, type TmCheckAppConfigOptions } from './src/tm-check-app-config';
export { tmCheckEntityDeclaration, TmPathResolver, type TmEntityFinding } from './src/tm-entity-checks';
export type { TmConfigProblem, TmConfigProblemCode } from './src/tm-config-problem';

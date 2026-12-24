// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';

import { tmCreateRule, tmStaticName, tmStaticString } from '../rule-helpers.js';

// tm/lazy-layouts (spec 0024 §2.1). Declarations are eager: they load with
// the app, so a layout a declaration references statically would ship in the
// first bundle of every user. Each layout member is therefore an inline
// `() => import('…')`, which the build turns into a chunk of its own. So is
// an entity declaration's `lazy` part (spec 0029 §3), whose members would
// otherwise ship with the app too.

/**
 * The declaration members that hold a layout. `panel` is an app-bar slot's
 * panel, which the shell loads the same way, and `lazy` an entity
 * declaration's lazy part, which loads with the entity metadata.
 */
const LAYOUT_MEMBERS: ReadonlySet<string> = new Set([
  'details',
  'page',
  'create',
  'search',
  'component',
  'display',
  'dialog',
  'home',
  'settingsEditor',
  'panel',
  'lazy',
]);

/** The declaration functions whose arguments the rule reads. */
const DECLARATION_FUNCTIONS: ReadonlySet<string> = new Set([
  'tmEntity',
  'tmPage',
  'tmFeature',
  'tmWidget',
  'tmOverride',
  'tmCodedReport',
]);

/**
 * Members whose keys are free, not declaration members: `icons` maps icon
 * names to their data, and `providers` holds Angular providers. Neither is
 * entered.
 */
const OPAQUE_MEMBERS: ReadonlySet<string> = new Set(['icons', 'providers']);

/**
 * The layout member that may also be written as an object, whose own layout
 * members are then checked: an entity's `details` (`{ page, create, … }`).
 */
const OBJECT_FORM_MEMBERS: ReadonlySet<string> = new Set(['details']);

// The sharing dialogs' loaders (spec 0034 §2.3) return an inline import of
// their entry point, so calling one in a declaration loads nothing.
/**
 * The platform's own dialog loaders, which `dialog` may call instead of an
 * inline import: each returns a loader that imports `@tellma/core/sharing`,
 * so the call itself loads nothing.
 */
const PLATFORM_DIALOG_LOADERS: ReadonlySet<string> = new Set(['tmShareDialog', 'tmTransferDialog']);

/**
 * The function that loads a feature's strings beside its code (spec 0024
 * §7.3). Its first argument is the code's loader, so a call of it is as lazy
 * as that loader.
 */
const STRINGS_LOADER = 'ɵtmWithStrings';

/**
 * The platform's own part loaders, which its stock declarations call in any
 * layout member: each returns a loader that imports one of `@tellma/core`'s
 * lazy entry points with its strings and picks a part of it, so the call
 * itself loads nothing.
 */
const PLATFORM_PART_LOADERS: ReadonlySet<string> = new Set([
  'tmAdminPart',
  'tmAttentionPart',
  'tmReportPart',
  'tmStudioPart',
  'tmWidgetPart',
]);

/** Unwraps `x as T` and `x satisfies T`. */
function unwrap(node: TSESTree.Node): TSESTree.Node {
  return node.type === AST_NODE_TYPES.TSAsExpression || node.type === AST_NODE_TYPES.TSSatisfiesExpression
    ? unwrap(node.expression)
    : node;
}

/**
 * Whether `node` is `import('…')` with a literal specifier. The specifier and
 * the import itself may be cast: the platform's own declarations load its
 * lazy entry points as `(import('@tellma/core/x' as string) as Promise<M>)`,
 * so that the package build does not follow the import back into a cycle.
 */
function isLiteralImport(node: TSESTree.Node): boolean {
  const call = unwrap(node);
  return call.type === AST_NODE_TYPES.ImportExpression && tmStaticString(unwrap(call.source)) !== null;
}

/**
 * Whether `node` is a lazy loader: an arrow function with no parameters whose
 * body is `import('…')`, optionally cast, and optionally followed by one
 * `.then(…)` that picks the export; or whose body gives such a loader to the
 * platform's strings loader.
 */
function isLazyLoader(node: TSESTree.Node): boolean {
  if (node.type !== AST_NODE_TYPES.ArrowFunctionExpression || node.params.length > 0) {
    return false;
  }
  const body = unwrap(node.body);
  if (isLiteralImport(body)) {
    return true;
  }
  if (body.type === AST_NODE_TYPES.CallExpression && body.callee.type === AST_NODE_TYPES.Identifier && body.callee.name === STRINGS_LOADER) {
    return body.arguments[0] !== undefined && isLazyLoader(body.arguments[0]);
  }
  return (
    body.type === AST_NODE_TYPES.CallExpression &&
    body.callee.type === AST_NODE_TYPES.MemberExpression &&
    tmStaticName(body.callee.property, body.callee.computed) === 'then' &&
    isLiteralImport(body.callee.object)
  );
}

/**
 * Whether `node` calls one of the platform's dialog loaders, such as
 * `tmShareDialog()`, with no arguments.
 */
function isPlatformDialogLoader(node: TSESTree.Node): boolean {
  const call = unwrap(node);
  return (
    call.type === AST_NODE_TYPES.CallExpression &&
    call.arguments.length === 0 &&
    call.callee.type === AST_NODE_TYPES.Identifier &&
    PLATFORM_DIALOG_LOADERS.has(call.callee.name)
  );
}

/** Whether `node` calls one of the platform's part loaders with an inline pick, such as `tmAdminPart((m) => m.TmAccessPage)`. */
function isPlatformPartLoader(node: TSESTree.Node): boolean {
  const call = unwrap(node);
  return (
    call.type === AST_NODE_TYPES.CallExpression &&
    call.callee.type === AST_NODE_TYPES.Identifier &&
    PLATFORM_PART_LOADERS.has(call.callee.name) &&
    call.arguments[0]?.type === AST_NODE_TYPES.ArrowFunctionExpression
  );
}

/**
 * `tm/lazy-layouts`: in the arguments of a declaration function (`tmEntity`,
 * `tmPage`, `tmFeature`, `tmWidget`, `tmOverride`, `tmCodedReport`), every
 * layout member (`details`, `page`, `create`, `search`, `component`,
 * `display`, `dialog`, `home`, `settingsEditor`, `panel`), and an entity's
 * `lazy` part, must be
 * `() => import('…')`, its specifier a literal, even when cast. An entity's `details` may instead be an object whose
 * own layout members (`page`, `create`) are checked; `icons` and `providers`
 * are not entered. A `dialog` may also call the platform's
 * `tmShareDialog()` or `tmTransferDialog()`, whose loaders are lazy. The
 * platform's stock declarations may load a part's strings beside it, through
 * its strings loader or its own part loaders.
 */
export const tmLazyLayouts = tmCreateRule({
  name: 'lazy-layouts',
  meta: {
    type: 'problem',
    docs: {
      description: "Requires every layout member of a declaration, and an entity's lazy part, to be an inline () => import('…').",
    },
    schema: [],
    messages: {
      notLazy:
        "'{{member}}' must be () => import('…') with a literal path, so what it loads comes in a chunk of its own instead of with the app.",
    },
  },
  defaultOptions: [],
  create(context) {
    /**
     * Walks the object and array literals of one declaration's arguments. A
     * nested declaration call is left to its own visit, and functions are not
     * entered: their bodies run later and declare nothing.
     */
    const walk = (node: TSESTree.Node): void => {
      if (node.type === AST_NODE_TYPES.ArrayExpression) {
        for (const element of node.elements) {
          if (element !== null) {
            walk(element);
          }
        }
        return;
      }
      if (node.type === AST_NODE_TYPES.TSAsExpression || node.type === AST_NODE_TYPES.TSSatisfiesExpression) {
        walk(node.expression);
        return;
      }
      if (node.type !== AST_NODE_TYPES.ObjectExpression) {
        return;
      }
      for (const property of node.properties) {
        if (property.type !== AST_NODE_TYPES.Property) {
          continue; // a spread's members are checked where they are written
        }
        const name = tmStaticName(property.key, property.computed);
        if (name !== null && OPAQUE_MEMBERS.has(name)) {
          continue;
        }
        if (name !== null && LAYOUT_MEMBERS.has(name)) {
          const value = unwrap(property.value);
          if (OBJECT_FORM_MEMBERS.has(name) && value.type === AST_NODE_TYPES.ObjectExpression) {
            walk(value);
          } else if (
            !isLazyLoader(property.value) &&
            !isPlatformPartLoader(property.value) &&
            !(name === 'dialog' && isPlatformDialogLoader(property.value))
          ) {
            context.report({ node: property.value, messageId: 'notLazy', data: { member: name } });
          }
          continue;
        }
        walk(property.value);
      }
    };

    return {
      CallExpression(node) {
        if (node.callee.type === AST_NODE_TYPES.Identifier && DECLARATION_FUNCTIONS.has(node.callee.name)) {
          node.arguments.forEach(walk);
        }
      },
    };
  },
});

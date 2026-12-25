// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * tm/no-angular-import-call — shipped code never loads an Angular module
 * with `import('@angular/…')`. An app's main bundle reaches most of
 * Angular's modules already, some only through another of Angular's own, and
 * the bundler keeps every export of a module that is both in the main bundle
 * and the target of an `import()`. So the call that looks lazy puts the whole
 * module into the main bundle, even when it never runs. Load a module of the
 * package's own instead, which imports by name what it uses from Angular:
 * the bundler then drops what nothing uses.
 *
 * The config scopes the rule to the browser packages' shipped code: a spec
 * is in no bundle.
 */
const ANGULAR = /^@angular\//;

/** The module an `import()` names, or null when it is not a constant string. */
function specifierOf(source) {
  if (source.type === 'Literal' && typeof source.value === 'string') {
    return source.value;
  }
  if (source.type === 'TemplateLiteral' && source.expressions.length === 0) {
    return source.quasis[0].value.cooked;
  }
  return null;
}

export default /** @type {import('eslint').Rule.RuleModule} */ ({
  meta: {
    type: 'problem',
    docs: {
      description: 'Load Angular code through a module of your own: no import() of an @angular module.',
    },
    schema: [],
    messages: {
      importCall:
        "Do not load '{{module}}' with import(): an app that reaches the module already then keeps every export of it in " +
        'its main bundle. Import what you use by name in a module of your own, and load that one with import().',
    },
  },
  create(context) {
    return {
      ImportExpression(node) {
        const module = specifierOf(node.source);
        if (module !== null && ANGULAR.test(module)) {
          context.report({ node, messageId: 'importCall', data: { module } });
        }
      },
    };
  },
});

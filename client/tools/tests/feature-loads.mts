// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

// Which scopes of strings the code behind each lazy load of @tellma/core
// registers, read from the sources. The unit is a top-level declaration: it
// leads to the declarations it refers to, through imports and entry points,
// and to what its own import() calls load. A load that names its features with
// tmWithStrings ends the walk, since what lies behind it is checked with its
// own names. A template's @defer block needs no case of its own: its
// components are in the class's `imports`.

/** A top-level declaration, as `file#name`; `file#*` is a whole module. */
type Declaration = string;

/** One load whose code names the features it shows. */
export interface NamedLoad {
  /** The declaration the load is in, such as `src/routes/tm-route-hosts.ts#TM_ROUTE_HOST_LOADERS`. */
  readonly at: string;
  /** The features it names. */
  readonly names: readonly string[];
  /** Whether the walk found the code it loads; without it, `scopes` is empty whatever the code registers. */
  readonly found: boolean;
  /** The scopes the code behind it registers, each with the declarations that lead there. */
  readonly scopes: ReadonlyMap<string, string>;
  /** The loads whose code this one is in, as indexes in the list; empty when it is in the app's main bundle. */
  readonly within: readonly number[];
}

/** What the sources' lazy loads need. */
export interface FeatureLoads {
  /** The loads that name features. */
  readonly named: readonly NamedLoad[];
  /** Every scope the sources register. */
  readonly registered: ReadonlySet<string>;
  /** The scopes that the app's main bundle and the loads in it that name nothing register, each with the declarations that lead there. */
  readonly main: ReadonlyMap<string, string>;
}

/** What one declaration leads to. */
interface Uses {
  /** The declarations it refers to, and those its loads that name nothing load. */
  readonly to: Declaration[];
  /** The scopes it registers. */
  readonly scopes: string[];
  /** The loads in it that name features. */
  readonly loads: { readonly names: string[]; readonly to: Declaration[] }[];
}

/** One source file: its declarations and what each imported name stands for. */
interface Module {
  /** The file's path. */
  readonly path: string;
  /** The declarations by name. */
  readonly declarations: ReadonlyMap<string, ts.Node>;
  /** The imported names: the module and the name there. */
  readonly imports: ReadonlyMap<string, { readonly from: string; readonly name: string }>;
  /** The names the file exports from other modules; `*` lists the modules it exports whole. */
  readonly exports: ReadonlyMap<string, { readonly from: string; readonly name: string }>;
  /** The modules the file exports whole. */
  readonly stars: readonly string[];
}

/** The function that names a load's features. */
const NAMING = 'tmWithStrings';

/** The text of a literal, casts and parentheses aside. */
function literal(node: ts.Node | undefined): string | undefined {
  while (node && (ts.isAsExpression(node) || ts.isParenthesizedExpression(node))) {
    node = node.expression;
  }
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

/** Whether a node is an `import()`. */
function isImportCall(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
}

/** The names a call names after its first argument. */
function namesOf(call: ts.CallExpression): string[] {
  return call.arguments.slice(1).flatMap((argument) => literal(argument) ?? []);
}

/** Every call to a function of a name under a node. */
function callsTo(node: ts.Node, name: string): ts.CallExpression[] {
  const found: ts.CallExpression[] = [];
  const visit = (at: ts.Node): void => {
    if (ts.isCallExpression(at) && ts.isIdentifier(at.expression) && at.expression.text === name) {
      found.push(at);
    }
    ts.forEachChild(at, visit);
  };
  visit(node);
  return found;
}

/**
 * Reads the lazy loads of @tellma/core.
 *
 * @param core - The library's folder.
 * @returns The loads.
 */
export function readFeatureLoads(core: string): FeatureLoads {
  const modules = new Map<string, Module>();

  // --- The modules ---

  /** The file a specifier names, or `undefined` for another package's. */
  const fileOf = (from: string, specifier: string): string | undefined => {
    if (specifier.startsWith('.')) {
      return [`${resolve(dirname(from), specifier)}.ts`, join(resolve(dirname(from), specifier), 'index.ts')].find(existsSync);
    }
    const entry = /^@tellma\/core\/([a-z-]+)$/.exec(specifier)?.[1];
    return entry === undefined ? undefined : join(core, entry, 'public-api.ts');
  };

  const moduleOf = (path: string): Module => {
    let module = modules.get(path);
    if (module === undefined) {
      const declarations = new Map<string, ts.Node>();
      const imports = new Map<string, { from: string; name: string }>();
      const exports = new Map<string, { from: string; name: string }>();
      const stars: string[] = [];
      for (const statement of ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true).statements) {
        if (ts.isImportDeclaration(statement) && !statement.importClause?.isTypeOnly) {
          const from = fileOf(path, literal(statement.moduleSpecifier)!);
          const bindings = statement.importClause?.namedBindings;
          if (from !== undefined && bindings && ts.isNamedImports(bindings)) {
            for (const element of bindings.elements.filter(({ isTypeOnly }) => !isTypeOnly)) {
              imports.set(element.name.text, { from, name: (element.propertyName ?? element.name).text });
            }
          }
        } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !statement.isTypeOnly) {
          const from = fileOf(path, literal(statement.moduleSpecifier)!);
          if (from !== undefined && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
            for (const element of statement.exportClause.elements.filter(({ isTypeOnly }) => !isTypeOnly)) {
              exports.set(element.name.text, { from, name: (element.propertyName ?? element.name).text });
            }
          } else if (from !== undefined) {
            stars.push(from);
          }
        } else if (ts.isVariableStatement(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            const names = ts.isIdentifier(declaration.name) ? [declaration.name] : declaration.name.elements.flatMap((element) => ('name' in element && ts.isIdentifier(element.name) ? [element.name] : []));
            names.forEach((name) => declarations.set(name.text, declaration));
          }
        } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
          declarations.set(statement.name.text, statement);
        }
      }
      modules.set(path, (module = { path, declarations, imports, exports, stars }));
    }
    return module;
  };

  /** The declarations that a module's name stands for; every one of the module's for `*`. */
  const declared = (path: string, name: string): Declaration[] => {
    const module = moduleOf(path);
    if (name === '*') {
      return [
        ...[...module.declarations.keys()].map((own) => `${path}#${own}`),
        ...[...module.exports.values()].flatMap((target) => declared(target.from, target.name)),
        ...module.stars.flatMap((from) => declared(from, '*')),
      ];
    }
    const target = module.exports.get(name);
    return module.declarations.has(name)
      ? [`${path}#${name}`]
      : target
        ? declared(target.from, target.name)
        : module.stars.flatMap((from) => declared(from, name));
  };

  // --- What a load takes from its module ---

  /** The functions that load a module and give it to a `pick` of their caller, by name, with the module and the names they give themselves. */
  const helpers = new Map<string, { readonly from: string; readonly names: readonly string[] }>();

  /** The declarations a callback reads from a loaded module: `(m) => m.X`, `(m) => m.LAYOUTS.export()` or `({ X }) => …`. */
  const picked = (from: string, callback: ts.Node | undefined): Declaration[] => {
    const parameter = callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) ? callback.parameters[0]?.name : undefined;
    if (parameter && ts.isObjectBindingPattern(parameter)) {
      return parameter.elements.flatMap((element) => declared(from, ((element.propertyName ?? element.name) as ts.Identifier).text));
    }
    if (!parameter || !ts.isIdentifier(parameter)) {
      return declared(from, '*');
    }
    const found: Declaration[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === parameter.text) {
        const member = ts.isPropertyAccessExpression(node.parent) ? `.${node.parent.name.text}` : '';
        // A table of loaders gives one of them, which is a declaration of its own here.
        found.push(...declared(from, node.name.text).map((declaration) => declaration + member));
      } else {
        ts.forEachChild(node, visit);
      }
    };
    visit((callback as ts.ArrowFunction).body);
    return found;
  };

  /** The declarations an `import()` loads. */
  const loaded = (path: string, call: ts.CallExpression): Declaration[] => {
    const specifier = literal(call.arguments[0]);
    const from = specifier === undefined ? undefined : fileOf(path, specifier);
    if (from === undefined) {
      return [];
    }
    let node: ts.Node = call;
    while (ts.isAsExpression(node.parent) || ts.isParenthesizedExpression(node.parent) || ts.isAwaitExpression(node.parent)) {
      node = node.parent;
    }
    const { parent } = node;
    if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
      return parent.name.elements.flatMap((element) => declared(from, ((element.propertyName ?? element.name) as ts.Identifier).text));
    }
    return ts.isPropertyAccessExpression(parent) && parent.name.text === 'then'
      ? picked(from, (parent.parent as ts.CallExpression).arguments[0])
      : declared(from, '*');
  };

  /** A text, or the text of the constant a name stands for. */
  const constant = (module: Module, node: ts.Node | undefined): string | undefined => {
    if (node === undefined || !ts.isIdentifier(node)) {
      return literal(node);
    }
    const target = module.imports.get(node.text);
    const [found] = target ? declared(target.from, target.name) : [`${module.path}#${node.text}`];
    const [path, name] = found?.split('#') ?? [];
    const declaration = name === undefined ? undefined : moduleOf(path!).declarations.get(name);
    return declaration && ts.isVariableDeclaration(declaration) ? literal(declaration.initializer) : undefined;
  };

  // --- What a declaration leads to ---

  const known = new Map<Declaration, Uses>();
  const usesOf = (declaration: Declaration): Uses => {
    const cached = known.get(declaration);
    if (cached) {
      return cached;
    }
    const uses: Uses = { to: [], scopes: [], loads: [] };
    known.set(declaration, uses);
    const [path, name, member] = /^(.*)#([^.]*)(?:\.(.*))?$/.exec(declaration)!.slice(1);
    const module = moduleOf(path!);
    let root = module.declarations.get(name!)!;
    // One loader of a table, when the declaration is an object that has it.
    if (member !== undefined && ts.isVariableDeclaration(root) && root.initializer) {
      let table: ts.Node = root.initializer;
      while (ts.isAsExpression(table) || ts.isSatisfiesExpression(table)) {
        table = table.expression;
      }
      root = (ts.isObjectLiteralExpression(table) && table.properties.find((property) => property.name?.getText() === member)) || root;
    }

    /** The variables whose loader a named load takes, so their own import() is no load of its own. */
    const taken = new Set<ts.Node>();
    /** The loads under a node. */
    const loadsUnder = (node: ts.Node): Declaration[] => (isImportCall(node) ? loaded(path!, node) : children(node).flatMap(loadsUnder));
    for (const call of callsTo(root, NAMING)) {
      const [code] = call.arguments;
      const variable = code && ts.isIdentifier(code) ? callsVariable(root, code.text) : undefined;
      if (variable) {
        taken.add(variable);
      }
    }
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node) || taken.has(node)) {
        return;
      }
      if (ts.isCallExpression(node)) {
        const callee = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : '';
        const helper = helpers.get(callee);
        if (callee === NAMING && node.arguments.length > 0) {
          const [code] = node.arguments;
          uses.loads.push({ names: namesOf(node), to: loadsUnder((ts.isIdentifier(code!) && callsVariable(root, code.text)) || code!) });
          return;
        }
        if (helper) {
          uses.loads.push({ names: [...helper.names, ...namesOf(node)], to: picked(helper.from, node.arguments[0]) });
          return;
        }
        const scope = callee === 'ɵregisterStrings' ? constant(module, node.arguments[0]) : undefined;
        if (scope !== undefined) {
          uses.scopes.push(scope.split('.', 1)[0]!);
        }
        if (isImportCall(node)) {
          uses.to.push(...loaded(path!, node));
          return;
        }
      }
      // A name the declaration refers to; a member of something else is no name.
      if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
        const target = module.imports.get(node.text);
        uses.to.push(...(target ? declared(target.from, target.name) : module.declarations.has(node.text) && node.text !== name ? [`${path}#${node.text}`] : []));
      }
      ts.forEachChild(node, visit);
    };
    if (!helpers.has(name!)) {
      visit(root);
    }
    return uses;
  };

  /** Everything some declarations lead to, up to the loads that name features, each with the declaration that led there. */
  const reach = (from: readonly Declaration[]): Map<Declaration, Declaration | null> => {
    const seen = new Map<Declaration, Declaration | null>(from.map((declaration) => [declaration, null]));
    for (const declaration of seen.keys()) {
      usesOf(declaration).to.forEach((next) => seen.has(next) || seen.set(next, declaration));
    }
    return seen;
  };

  /** The scopes that the reached declarations register, with the way to each. */
  const scopesIn = (reached: ReadonlyMap<Declaration, Declaration | null>): Map<string, string> => {
    const scopes = new Map<string, string>();
    for (const declaration of reached.keys()) {
      for (const scope of usesOf(declaration).scopes) {
        const way: string[] = [];
        for (let at: Declaration | null | undefined = declaration; at; at = reached.get(at)) {
          way.unshift(short(at));
        }
        scopes.set(scope, scopes.get(scope) ?? way.join(' > '));
      }
    }
    return scopes;
  };
  const short = (declaration: Declaration): string => relative(core, declaration).replaceAll('\\', '/');

  // --- The helpers first, since a call of one is a load ---
  const files = readdirSync(core, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !/\.spec\.ts$|testing/.test(file) && file !== 'public-api.ts')
    .map((file) => join(core, file));
  for (const file of files) {
    for (const [name, declaration] of moduleOf(file).declarations) {
      for (const call of callsTo(declaration, NAMING)) {
        const [load] = callImports(call);
        const then = load && /\.then\(pick\)/.test(call.arguments[0]!.getText());
        if (then) {
          helpers.set(name, { from: fileOf(file, literal(load.arguments[0])!)!, names: namesOf(call) });
        }
      }
    }
  }

  // --- The named loads, and the main bundle's own ---
  const sites = files.flatMap((file) =>
    [...moduleOf(file).declarations.keys()].flatMap((name) => usesOf(`${file}#${name}`).loads.map((load) => ({ ...load, at: `${file}#${name}`, reached: reach(load.to) }))),
  );
  // An entry of the main bundle is what the primary entry point exports.
  const main = reach(declared(join(core, 'public-api.ts'), '*'));
  return {
    registered: new Set(files.flatMap((file) => [...moduleOf(file).declarations.keys()].flatMap((name) => usesOf(`${file}#${name}`).scopes))),
    main: scopesIn(main),
    named: sites.map(({ at, names, to, reached }) => ({
      at: short(at),
      names,
      found: to.length > 0,
      scopes: scopesIn(reached),
      within: main.has(at) ? [] : sites.flatMap((outer, index) => (outer.reached.has(at) ? [index] : [])),
    })),
  };
}

/** A node's children. */
function children(node: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  ts.forEachChild(node, (child) => void found.push(child));
  return found;
}

/** The `import()` calls under a node. */
function callImports(node: ts.Node): ts.CallExpression[] {
  return isImportCall(node) ? [node] : children(node).flatMap(callImports);
}

/** The variable of a name declared under a node. */
function callsVariable(node: ts.Node, name: string): ts.Node | undefined {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
    return node;
  }
  for (const child of children(node)) {
    const found = callsVariable(child, name);
    if (found) {
      return found;
    }
  }
  return undefined;
}

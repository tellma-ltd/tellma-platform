// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/** Run with `node --test "plans/platform-core/tools/numbered-slots/*.test.mjs"`. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mayEdit } from './scope.mjs';
import { wordsOf } from './words.mjs';

/** A line's spellings, as `kind:text`. */
const spellings = (text, extension) => wordsOf(text, extension).words.map((word) => `${word.kind}:${text.slice(word.index, word.index + word.length)}`);

/** Each case: what it shows, the file's extension, a line, and its spellings. */
const cases = [
  // --- C# ---
  ['a bare name in SQL', 'cs', String.raw`Line("SELECT [u].[Name], [u].[Name2]");`, ['word:Name']],
  ['a wire name', 'cs', String.raw`writer.WriteString("name", tenant.Name);`, ['word:name']],
  ['a request body', 'cs', String.raw`JsonObject created = new() { ["code"] = "C", ["name"] = "High limit" };`, ['word:name']],
  ['a wire name with escaped quotes', 'cs', String.raw`Send("{\"name\": 1, \"name2\": 2}");`, ['word:name']],
  ['a wire name with doubled quotes', 'cs', String.raw`Send(@"{""title"": 1}");`, ['word:title']],
  ['a wire name in a raw text', 'cs', String.raw`Send("""{"label":"One"}""");`, ['word:label']],
  ['JSON pointers', 'cs', String.raw`Add("/label", "/label2", "/label3", "/columns/0/label");`, ['word:label', 'word:label']],
  ['a JSON path', 'cs', String.raw`Line("JSON_VALUE(x, '$.title')", "entities[0].title");`, ['word:title', 'word:title']],
  ['a pattern of names', 'cs', String.raw`property.Name is "label" or "label2" or "label3"`, ['word:label']],
  ['a name a hole completes', 'cs', 'language == 1 ? "Name" : $"Name{language}"', ['word:Name', 'built:Name']],
  ['a name a suffix is added to', 'cs', '"Name" + suffix', ['built:Name']],
  ['a nameof a suffix is added to', 'cs', 'string column = nameof(Dashboard.Title) + slot.ToString();', ['built:Title']],
  ['a nameof a digit is added to', 'cs', 'nameof(Dashboard.Title) + "2"', ['built:Title']],
  ['a nameof a text is added to', 'cs', 'nameof(Role.Name) + ", more"', []],
  ['the suffixes of slots 2 and 3', 'cs', '[$"{group}", $"{group}2", $"{group}3"]', ['built:{group}2']],
  ['the list of suffixes', 'cs', 'string[] suffixes = ["", "2", "3"];', ['built:"", "2", "3"']],
  ['code, which the compiler reads', 'cs', 'x.Name = y.Title; // "name"', []],
  ['the expression in a hole, which is code', 'cs', '$"The user {user.Name}."', []],

  // --- TypeScript ---
  ['a select a hole completes', 'ts', "const select = `Id,Title${slot > 1 ? `,Title${String(slot)}` : ''}`;", ['built:Title', 'built:Title']],
  ['a path with the suffixes of slots 2 and 3', 'ts', '[path, `${path}2`, `${path}3`]', ['built:${path}2']],
  ['a row read by the suffixes', 'ts', '[row[name], row[`${name}2`], row[`${name}3`]]', ['built:${name}2']],
  ['a name a suffix is added to', 'ts', "model['title' + slot.suffix]", ['built:title']],
  ['a wire name a hole completes', 'ts', 'row[`title${String(slot)}`]', ['built:title']],
  ['a variable the suffixes are added to', 'ts', "[row[name], row[name + '2'], row[name + '3']]", ["built:name + '2'"]],
  ['a closing tag', 'ts', 'template: `<label>City</label>`', []],
  ['a 2 with no 3 beside it', 'ts', '`${width}2`', []],
  ['an unquoted key beside its slot 2', 'ts', 'const row: TmJsonObject = { title: null, title2: null, description: null };', ['key:title']],
  ['an unquoted key with no slot beside it', 'ts', "open({ title: 'Edit', label2: null });", []],
  ['an unquoted key in the C# spelling, which an untyped request holds', 'ts', 'body: { entities: [{ Id: 0, Title: report.title }] }', ['key:Title']],
  ['an unquoted key after a spread', 'ts', 'labelOf({ ...term, label: undefined, label2: undefined });', ['key:label']],
  ["a type's member, which rename.mjs renames", 'ts', 'interface Row { readonly name: string; readonly name3?: string }', []],

  // --- Data and templates ---
  ['a JSON key and value', 'json', '{ "name": "Id", "path": "Name", "at": "/label" }', ['word:name', 'word:Name', 'word:label']],
  ['a column in SQL, its comment left out', 'sql', 'SELECT [Name] -- the Name\nFROM x', ['word:Name']],
  ['a template', 'html', '<tm-field label="x" path="Name"><!-- Title --></tm-field>', ['word:Name']],
];

for (const [what, extension, line, expected] of cases) {
  test(`${extension}: ${what}`, () => {
    assert.deepEqual(spellings(line, extension), expected);
  });
}

test('a spelling no pattern judges is reported, and prose is not', () => {
  const line = "select('id, name, code'); fail('Type the name of it.');";
  const { words, skipped } = wordsOf(line, 'ts');
  assert.deepEqual(words, []);
  assert.deepEqual(skipped, [line.indexOf('name')]);
});

test('rename.mjs edits what it scanned and the client templates, and nothing else', () => {
  const scanned = new Set(['src/core/A.cs', 'src/core/obj/B.cs', 'client/projects/a.ts']);
  assert.equal(mayEdit('cs', 'src/core/A.cs', scanned), true);
  assert.equal(mayEdit('ts', 'client/projects/a.ts', scanned), true);
  assert.equal(mayEdit('ts', 'client/projects/a.html', scanned), true);
  assert.equal(mayEdit('ts', 'distributions/acme/src/app/a.html', scanned), true);
  for (const path of ['../elsewhere/A.cs', 'src/core/obj/B.cs', 'src/core/Data/Migrations/C.cs', 'src/core/D.cs', 'client/projects/a.html']) {
    assert.equal(mayEdit('cs', path, scanned), false, path);
  }
  for (const path of ['client/node_modules/x/a.html', 'client/dist/a.html', 'docs/a.html', '../client/a.html', 'client/projects/b.ts']) {
    assert.equal(mayEdit('ts', path, scanned), false, path);
  }
});

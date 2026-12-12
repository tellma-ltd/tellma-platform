// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Crud.Query;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §4.3-§4.4: a run sorts the request's arguments into supplied, defaulted and omitted
    // sets. A value converts by the platform's scalar grammars of its parameter's type, or from its
    // URL text; a JSON null leaves an optional parameter omitted and refuses a required one; an
    // absent argument takes the default when there is one, else is omitted or refused the same way.
    // Keys match ignoring case, and a key no parameter declares is ignored. The defaults evaluate in
    // one constant statement before the report's, and bind as ordinary arguments.
    /// <summary>One run's arguments: each declared parameter's effective value and where it came from, in document order.</summary>
    internal sealed class ReportArguments
    {
        /// <summary>The property of the request that holds the arguments, under which an argument's error is reported.</summary>
        private const string ArgumentsProperty = "Arguments";

        /// <summary>The parameters, in document order.</summary>
        private readonly List<Entry> _entries;

        /// <summary>Sorts the arguments.</summary>
        /// <param name="entries">The parameters, in document order.</param>
        private ReportArguments(List<Entry> entries)
        {
            _entries = entries;
        }

        /// <summary>
        ///     The parameters whose defaults apply, in document order: each one's position in the
        ///     document's list, and its default as a constant item of its type.
        /// </summary>
        public IReadOnlyList<(int Index, ConstantItem Item)> Defaults => [.. _entries
            .Where(static entry => entry.Source == ReportArgumentSource.Default)
            .Select(static entry => (entry.Index, new ConstantItem(entry.Default!, entry.Type!.Value)))];

        /// <summary>Whether a default applies, so the run evaluates the defaults first.</summary>
        public bool HasDefaults => _entries.Any(static entry => entry.Source == ReportArgumentSource.Default);

        /// <summary>The bound values by key, supplied and defaulted; an omitted parameter is absent.</summary>
        public IReadOnlyDictionary<string, object?> Values => _entries
            .Where(static entry => entry is { Type: not null, Source: not ReportArgumentSource.Omitted })
            .ToDictionary(static entry => entry.Key, static entry => entry.Value, StringComparer.OrdinalIgnoreCase);

        /// <summary>Every parameter whose type is known, declared with that type and nullable, in document order.</summary>
        public IReadOnlyList<QueryexParameterDeclaration> Declarations => [.. _entries
            .Where(static entry => entry.Type is not null)
            .Select(static entry => new QueryexParameterDeclaration(entry.Key, entry.Type!.Value, IsNotNull: false))];

        /// <summary>The keys of the omitted parameters.</summary>
        public IReadOnlyCollection<string> Omitted => [.. _entries.Where(static entry => entry is { Type: not null, Source: ReportArgumentSource.Omitted }).Select(static entry => entry.Key)];

        /// <summary>
        ///     Sorts a request's arguments over a document's parameters. Every refusal is collected
        ///     before any is thrown, so the caller sees each argument at fault at once.
        /// </summary>
        /// <param name="parameters">The document's parameters; null for none.</param>
        /// <param name="arguments">The request's arguments by key; null for none.</param>
        /// <returns>The sorted arguments, the defaults not yet evaluated.</returns>
        /// <exception cref="ValidationException">A required parameter binds no value, or a value does not convert.</exception>
        /// <exception cref="BadRequestException">The request names a parameter more than once, in keys that differ only in case.</exception>
        public static ReportArguments Sort(IReadOnlyList<ReportParameter>? parameters, IReadOnlyDictionary<string, JsonElement>? arguments)
        {
            List<Entry> entries = [];
            List<ValidationError> errors = [];
            for (int index = 0; index < (parameters?.Count ?? 0); index++)
            {
                ReportParameter? parameter = parameters![index];

                // A stored document that no longer binds an entry is left to the compile, as its uses are.
                if (parameter?.Key is null)
                {
                    continue;
                }

                // A parameter whose type the document does not state is left to the compile, which refuses its uses.
                QueryexType? type = parameter.Type is string spelled && ReportValidator.ParameterType(spelled) is (_, QueryexType known) ? known : null;
                bool required = parameter.Required == true;
                Entry entry = new(index, parameter.Key, type, parameter.Default);
                entries.Add(entry);
                if (type is not QueryexType declared)
                {
                    entry.Source = ReportArgumentSource.Omitted;
                    continue;
                }

                // --- Sent: a value converts, a null omits or refuses ---
                if (Find(arguments, parameter.Key) is JsonElement sent)
                {
                    if (sent.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
                    {
                        entry.Source = ReportArgumentSource.Omitted;
                        if (required)
                        {
                            errors.Add(Error(parameter.Key, ReportValidationCodes.ArgumentRequired, ("key", parameter.Key)));
                        }
                    }
                    else if (QueryArgumentValues.TryConvert(declared, sent, urlText: true, out object? value))
                    {
                        (entry.Source, entry.Value) = (ReportArgumentSource.Supplied, value);
                    }
                    else
                    {
                        entry.Source = ReportArgumentSource.Omitted;
                        errors.Add(Error(parameter.Key, ReportValidationCodes.ArgumentInvalid, ("key", parameter.Key), ("type", ReportValidator.Spelling(declared))));
                    }

                    continue;
                }

                // --- Not sent: the default, else omitted or refused ---
                if (!string.IsNullOrWhiteSpace(parameter.Default))
                {
                    entry.Source = ReportArgumentSource.Default;
                }
                else
                {
                    entry.Source = ReportArgumentSource.Omitted;
                    if (required)
                    {
                        errors.Add(Error(parameter.Key, ReportValidationCodes.ArgumentRequired, ("key", parameter.Key)));
                    }
                }
            }

            return errors.Count > 0 ? throw new ValidationException(errors) : new ReportArguments(entries);
        }

        /// <summary>Binds the evaluated defaults: each applied default's value, in the order of <see cref="Defaults" />.</summary>
        /// <param name="row">The constant statement's one row, a column per applied default.</param>
        /// <exception cref="ArgumentException">The row does not hold one column per applied default.</exception>
        public void ApplyDefaults(QueryRowSet row)
        {
            ArgumentNullException.ThrowIfNull(row);
            Entry[] defaulted = [.. _entries.Where(static entry => entry.Source == ReportArgumentSource.Default)];
            if (row.Columns.Count != defaulted.Length || row.RowCount != 1)
            {
                throw new ArgumentException($"The defaults' statement answered {row.Columns.Count} columns in {row.RowCount} rows for {defaulted.Length} defaults.", nameof(row));
            }

            for (int column = 0; column < defaulted.Length; column++)
            {
                defaulted[column].Value = row.IsNull(column, 0) ? null : Clr(defaulted[column].Type!.Value, row.GetBuffer(column).GetValue(0)!);
            }
        }

        /// <summary>
        ///     The arguments of a statement: every parameter the statement references declared with
        ///     its stored type and nullable, bound to its supplied or defaulted value, or omitted.
        ///     A reference no parameter declares is left out, for the compile to refuse.
        /// </summary>
        /// <param name="references">The names the statement references.</param>
        /// <returns>The arguments; null when the statement references none.</returns>
        public QueryArguments? Bind(IEnumerable<string> references)
        {
            ArgumentNullException.ThrowIfNull(references);
            QueryArguments? bound = null;
            HashSet<string> seen = new(StringComparer.OrdinalIgnoreCase);
            foreach (string reference in references)
            {
                if (!seen.Add(reference)
                    || _entries.FirstOrDefault(entry => string.Equals(entry.Key, reference, StringComparison.OrdinalIgnoreCase)) is not { Type: QueryexType type } entry)
                {
                    continue;
                }

                QueryexParameterDeclaration declaration = new(entry.Key, type, IsNotNull: false);
                bound ??= new QueryArguments();
                _ = entry.Source == ReportArgumentSource.Omitted ? bound.Omit(declaration) : bound.Add(declaration, entry.Value);
            }

            return bound;
        }

        /// <summary>Every parameter's effective value, in document order, as the result echoes it.</summary>
        /// <returns>The echoes.</returns>
        public IReadOnlyList<ReportArgumentValue> Echo()
        {
            return [.. _entries.Select(static entry => new ReportArgumentValue(
                entry.Key,
                entry.Source == ReportArgumentSource.Omitted || entry.Value is null ? null : JsonSerializer.SerializeToElement(entry.Value, entry.Value.GetType(), TellmaJson.Options),
                entry.Source))];
        }

        /// <summary>The request's value of a parameter: the one key that equals its key ignoring case.</summary>
        /// <param name="arguments">The request's arguments; null for none.</param>
        /// <param name="key">The parameter's key.</param>
        /// <returns>The value; null when the request sends none.</returns>
        /// <exception cref="BadRequestException">Keys that differ only in case name the parameter more than once.</exception>
        private static JsonElement? Find(IReadOnlyDictionary<string, JsonElement>? arguments, string key)
        {
            if (arguments is null)
            {
                return null;
            }

            KeyValuePair<string, JsonElement>[] matches = [.. arguments.Where(argument => string.Equals(argument.Key, key, StringComparison.OrdinalIgnoreCase))];
            return matches.Length switch
            {
                0 => null,
                1 => matches[0].Value,
                _ => throw new BadRequestException(
                    $"The arguments name the parameter '{key}' more than once.",
                    new Dictionary<string, object?>(StringComparer.Ordinal) { ["parameter"] = key }),
            };
        }

        /// <summary>An evaluated default as the CLR value its parameter's type binds: a number as a decimal.</summary>
        /// <param name="type">The parameter's type.</param>
        /// <param name="value">The value the reader gave.</param>
        /// <returns>The value.</returns>
        private static object Clr(QueryexType type, object value)
        {
            // A number arrives in whichever width its expression computed; the parameter binds a decimal.
            return type == QueryexType.QxNumeric
                ? value switch
                {
                    decimal number => number,
                    double floating => (decimal)floating,
                    _ => Convert.ToDecimal(value, CultureInfo.InvariantCulture),
                }
                : value;
        }

        /// <summary>An argument's refusal, at <c>arguments.&lt;key&gt;</c>.</summary>
        /// <param name="key">The parameter's key.</param>
        /// <param name="code">The code.</param>
        /// <param name="arguments">The code's arguments.</param>
        /// <returns>The error.</returns>
        private static ValidationError Error(string key, string code, params (string Name, object? Value)[] arguments)
        {
            return new ValidationError(
                ValidationPath.Root.Property(ArgumentsProperty).Property(key),
                code,
                arguments.ToDictionary(static argument => argument.Name, static argument => argument.Value, StringComparer.Ordinal));
        }

        /// <summary>One parameter's effective value.</summary>
        /// <param name="index">The parameter's position in the document's list.</param>
        /// <param name="key">The parameter's key.</param>
        /// <param name="type">The parameter's type; null when the document states none it knows.</param>
        /// <param name="default">The parameter's default; null for none.</param>
        private sealed class Entry(int index, string key, QueryexType? type, string? @default)
        {
            /// <summary>The parameter's position in the document's list.</summary>
            public int Index { get; } = index;

            /// <summary>The parameter's key.</summary>
            public string Key { get; } = key;

            /// <summary>The parameter's type; null when the document states none it knows.</summary>
            public QueryexType? Type { get; } = type;

            /// <summary>The parameter's default; null for none.</summary>
            public string? Default { get; } = @default;

            /// <summary>Where the value came from.</summary>
            public ReportArgumentSource Source { get; set; }

            /// <summary>The bound CLR value; null for SQL <c>NULL</c> or an omitted parameter.</summary>
            public object? Value { get; set; }
        }
    }
}

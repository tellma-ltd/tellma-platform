// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Queryex.Diagnostics;

namespace Tellma.Core.Queryex.Binding
{
    /// <summary>
    ///     Refuses localized fields where a criterion has to mean the same in every language.
    /// </summary>
    /// <remarks>
    ///     A localized field reads whichever slot holds the reader's language, so a criterion over one
    ///     answers by the reader. Inside <see cref="FilterTree.LanguageNeutral" /> that is a mistake in
    ///     the text, reported at each field that makes it.
    /// </remarks>
    internal static class LocalizedCheck
    {
        /// <summary>Reports every localized field an expression reads.</summary>
        /// <param name="expression">The bound expression.</param>
        /// <param name="scope">Where to record the problems.</param>
        internal static void Refuse(TypedExpr expression, DiagnosticScope scope)
        {
            if (!expression.ContainsLocalized)
            {
                return;
            }

            if (expression is TypedPath path)
            {
                Refuse(path, scope);
                return;
            }

            foreach (TypedExpr child in expression.Children)
            {
                Refuse(child, scope);
            }
        }

        /// <summary>Reports one path that ends at a localized field, by the whole path as the schema spells it.</summary>
        /// <param name="path">The path.</param>
        /// <param name="scope">Where to record the problem.</param>
        private static void Refuse(TypedPath path, DiagnosticScope scope)
        {
            scope.Report(
                DiagnosticCodes.LocalizedFieldNotPermitted,
                path.Span,
                DiagnosticArgumentNames.Name,
                string.Join('.', path.Navigations.Select(static navigation => navigation.Name).Append(path.Property.Name)));
        }
    }
}

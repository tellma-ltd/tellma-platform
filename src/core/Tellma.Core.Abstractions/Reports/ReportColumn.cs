// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Queryex;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>One column of a report's result: a term of its document, with what it reads and how it displays.</summary>
    /// <param name="Role">What the term is in the result: a list's column, a grouping dimension, a pivot's attribute, or a measure.</param>
    /// <param name="Kind">What the term reads: a value, a text, a navigation, an image, a file, or an expression.</param>
    /// <param name="Type">The term's query language type; a navigation's, an image's and a file's is its key's.</param>
    /// <param name="Scale">A numeric value's or expression's scale; null otherwise.</param>
    /// <param name="Label1">The label in content slot 1, as stored; all labels null to derive one from the path, else the expression.</param>
    /// <param name="Label2">The label in content slot 2.</param>
    /// <param name="Label3">The label in content slot 3.</param>
    /// <param name="LabelKey">A string resource key instead of the three labels.</param>
    /// <param name="Path">The term's column key, for derived labels and drill conditions; null for an expression.</param>
    /// <param name="Expression">An expression term's text as stored: the header when nothing else names it; null for a path.</param>
    /// <param name="Entity">A navigation's target entity, such as <c>acme.Customer</c>; null otherwise.</param>
    /// <param name="Display">The effective display: the stated one, else the inferred or the type's default; null for a navigation, an image or a file.</param>
    /// <param name="Format">The effective display's parameters; null when none is set.</param>
    /// <param name="BlobKind">An image's or a file's blob kind, which its ids belong to; null otherwise.</param>
    /// <param name="Dimension">
    ///     A pivot dimension's position among its own axis's dimensions, counted from 0 on each axis,
    ///     so a row dimension and a column dimension can both be 0; a pivot attribute's dimension's,
    ///     which is 0, the only row dimension; null otherwise.
    /// </param>
    /// <param name="Axis">A pivot dimension's or attribute's axis: 0 for rows, 1 for columns; null otherwise.</param>
    /// <param name="Expand">Whether a pivot dimension opens expanded; null otherwise.</param>
    /// <param name="Order">
    ///     A pivot dimension's member order when it is descending, which a client that sorts a
    ///     navigation's or a text's members by their display text again follows; null otherwise,
    ///     ascending.
    /// </param>
    public sealed record ReportColumn(
        ReportColumnRole Role,
        ReportColumnKind Kind,
        QueryexType Type,
        int? Scale,
        string? Label1,
        string? Label2,
        string? Label3,
        string? LabelKey,
        string? Path,
        string? Expression,
        string? Entity,
        ReportDisplay? Display,
        ReportFormat? Format,
        string? BlobKind,
        int? Dimension,
        int? Axis,
        bool? Expand,
        ReportSortOrder? Order = null);

    /// <summary>What a term is in a report's result.</summary>
    public enum ReportColumnRole
    {
        /// <summary>A list's column, whose cells belong to one row of the root.</summary>
        Column,

        /// <summary>A grouping key: a summary's key, a pivot's or a chart's dimension.</summary>
        Dimension,

        /// <summary>A column a pivot with one row dimension shows beside each of its members.</summary>
        Attribute,

        /// <summary>An aggregate over the rows of a group, a cell or a point.</summary>
        Measure,
    }

    /// <summary>What a term reads.</summary>
    public enum ReportColumnKind
    {
        /// <summary>A scalar path, such as <c>Amount</c>.</summary>
        Value,

        /// <summary>A multilingual text path, read in every slot the tenant admits.</summary>
        Text,

        /// <summary>A navigation, read as its key and its display-name columns.</summary>
        Navigation,

        /// <summary>An image, read as its id and its variants.</summary>
        Image,

        /// <summary>A file, read as its id and its name.</summary>
        File,

        /// <summary>A query language expression.</summary>
        Expression,
    }
}

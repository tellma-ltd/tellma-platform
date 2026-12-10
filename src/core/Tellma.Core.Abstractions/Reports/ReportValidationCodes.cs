// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>The codes a report's save, delete or run is refused with, each a resource key the client renders with the error's arguments.</summary>
    public static class ReportValidationCodes
    {
        /// <summary>
        ///     The definition document holds a member its shape does not declare, or a value its member
        ///     cannot hold: an unknown or reserved member, a required member left out or null, a label
        ///     longer than 255 characters, a term with both or neither of a path and an expression, an
        ///     ordering that names no column, or a calendar or parameter type outside the vocabulary.
        ///     Argument: <c>pointer</c>, the JSON pointer of the member.
        /// </summary>
        public const string UnknownMember = "Report.UnknownMember";

        /// <summary>
        ///     The report's root names neither an entity stack that serves queries nor a child
        ///     entity's query surface. Arguments: <c>pointer</c>, empty; <c>root</c>, the root as stored.
        /// </summary>
        public const string UnknownRoot = "Report.UnknownRoot";

        /// <summary>
        ///     The document does not hold exactly the block the report's kind names: the block is
        ///     missing (at the empty pointer), another kind's block is present (at its pointer), or a
        ///     list holds drill-through columns. Arguments: <c>pointer</c>; <c>kind</c>, the block the
        ///     kind names: <c>list</c>, <c>summary</c>, <c>pivot</c> or <c>chart</c>.
        /// </summary>
        public const string KindMismatch = "Report.KindMismatch";

        /// <summary>
        ///     A list of terms, dimensions, drill-through columns or parameters holds too few or too
        ///     many entries. Arguments: <c>pointer</c>; <c>count</c>, the entries held; <c>min</c> and
        ///     <c>max</c>, the bounds.
        /// </summary>
        public const string TermCount = "Report.TermCount";

        /// <summary>A column key does not resolve from the root. Arguments: <c>pointer</c>; <c>path</c>, the key.</summary>
        public const string UnknownPath = "Report.UnknownPath";

        /// <summary>
        ///     An image or file column key appears outside a list. Arguments: <c>pointer</c>;
        ///     <c>path</c>, the key.
        /// </summary>
        public const string BlobTermNotInList = "Report.BlobTermNotInList";

        /// <summary>
        ///     A dimension asks for a tree, but its key is not a navigation to a tree entity.
        ///     Argument: <c>pointer</c>, the dimension's <c>tree</c> member.
        /// </summary>
        public const string NotATree = "Report.NotATree";

        /// <summary>A list holds a group-level predicate. Argument: <c>pointer</c>.</summary>
        public const string HavingNotAllowed = "Report.HavingNotAllowed";

        /// <summary>
        ///     A block's <c>top</c> is out of range. Arguments: <c>pointer</c>; <c>top</c>, the value;
        ///     <c>min</c> and <c>max</c>, the bounds.
        /// </summary>
        public const string TopOutOfRange = "Report.TopOutOfRange";

        /// <summary>
        ///     A chart holds a number of dimensions its type does not take. Arguments: <c>pointer</c>;
        ///     <c>type</c>, the chart's type; <c>count</c>, the dimensions held; <c>min</c> and
        ///     <c>max</c>, the bounds.
        /// </summary>
        public const string ChartDimensions = "Report.ChartDimensions";

        /// <summary>
        ///     A chart's measure is not numeric. Arguments: <c>pointer</c>; <c>type</c>, the measure's
        ///     query language type, or null for a column key that holds no value, such as a navigation.
        /// </summary>
        public const string ChartMeasureNotNumeric = "Report.ChartMeasureNotNumeric";

        /// <summary>
        ///     A chart's type is reserved for a later renderer. Arguments: <c>pointer</c>; <c>type</c>,
        ///     the type as written.
        /// </summary>
        public const string ChartTypeUnsupported = "Report.ChartTypeUnsupported";

        /// <summary>
        ///     A display, or a format member, does not suit the term or parameter it is set on: an
        ///     unknown display, a display its type does not take, an override on a navigation, text,
        ///     image or file column, a format member the display does not read, decimals outside 0–6,
        ///     or a chart measure whose display is not numeric. Arguments: <c>pointer</c>;
        ///     <c>display</c>, the display as written or in effect, when known; <c>type</c>, the value's
        ///     query language type, when known.
        /// </summary>
        public const string DisplayIncompatible = "Report.DisplayIncompatible";

        /// <summary>
        ///     An <c>enum</c> display has none or both of a named enum and inline choices, or one of
        ///     them appears without that display. Argument: <c>pointer</c>.
        /// </summary>
        public const string EnumSourceInvalid = "Report.EnumSourceInvalid";

        /// <summary>
        ///     A format names an enum that is neither a known C# enum nor a value set. Arguments:
        ///     <c>pointer</c>; <c>enum</c>, the name as written.
        /// </summary>
        public const string UnknownEnum = "Report.UnknownEnum";

        /// <summary>
        ///     An <c>enum</c> display's inline choices are not valid: there are none or more than 100,
        ///     or a choice's value does not convert to the term's type or repeats another's, or its
        ///     label is longer than 255 characters. Arguments: <c>pointer</c>; <c>index</c>, the
        ///     choice's zero-based index, absent when the list as a whole is at fault.
        /// </summary>
        public const string ChoiceInvalid = "Report.ChoiceInvalid";

        /// <summary>
        ///     The document's format version is not one this platform reads. Arguments:
        ///     <c>pointer</c>; <c>version</c>, the version as written; <c>supported</c>, the newest the
        ///     platform reads.
        /// </summary>
        public const string FormatUnsupported = "Report.FormatUnsupported";

        /// <summary>
        ///     The document is larger than the platform stores. Arguments: <c>pointer</c>, empty;
        ///     <c>size</c>, its size in UTF-8 bytes; <c>max</c>, the most allowed.
        /// </summary>
        public const string TooLarge = "Report.TooLarge";

        /// <summary>A summary asks for a totals row but holds no measure. Argument: <c>pointer</c>.</summary>
        public const string TotalsNeedMeasure = "Report.TotalsNeedMeasure";

        /// <summary>
        ///     A pivot dimension's attribute reads a path that does not start with the dimension's own
        ///     key. Argument: <c>pointer</c>.
        /// </summary>
        public const string AttributeNotOfDimension = "Report.AttributeNotOfDimension";

        /// <summary>
        ///     An attribute of a pivot's row dimension that is not a tree has a type whose values have
        ///     no order, such as an identifier: such a row shows the greatest of an attribute's values
        ///     beside its dimension's key. Arguments: <c>pointer</c>; <c>type</c>, the attribute's type.
        /// </summary>
        public const string AttributeNotOrderable = "Report.AttributeNotOrderable";

        /// <summary>
        ///     A dimension has attributes, but it is not the only row dimension of a pivot. Argument:
        ///     <c>pointer</c>.
        /// </summary>
        public const string AttributesNeedOneRow = "Report.AttributesNeedOneRow";

        /// <summary>
        ///     A parameter's key is not a letter followed by up to 63 letters, digits or underscores.
        ///     Arguments: <c>pointer</c>; <c>key</c>, the key as written.
        /// </summary>
        public const string ParameterKeyInvalid = "Report.ParameterKeyInvalid";

        /// <summary>
        ///     A parameter's key repeats an earlier one's, ignoring case. Arguments: <c>pointer</c>,
        ///     the later key's; <c>key</c>, the key as written.
        /// </summary>
        public const string ParameterKeyDuplicate = "Report.ParameterKeyDuplicate";

        /// <summary>
        ///     A parameter names an entity but its type is not numeric. Arguments: <c>pointer</c>;
        ///     <c>key</c>, the parameter's key.
        /// </summary>
        public const string ParameterEntityNotNumeric = "Report.ParameterEntityNotNumeric";

        /// <summary>
        ///     A parameter's entity is not a top-level entity whose stack serves queries. Arguments:
        ///     <c>pointer</c>; <c>entity</c>, the entity as written.
        /// </summary>
        public const string ParameterEntityInvalid = "Report.ParameterEntityInvalid";

        /// <summary>
        ///     A referenced parameter states no type, and its uses leave its type unconstrained.
        ///     Arguments: <c>pointer</c>, the parameter's, or the first use's when the document does not
        ///     list it; <c>key</c>, the parameter's key.
        /// </summary>
        public const string ParameterTypeRequired = "Report.ParameterTypeRequired";

        /// <summary>
        ///     A parameter's stated type is not the type its uses infer. Arguments: <c>pointer</c>;
        ///     <c>key</c>, the parameter's key; <c>type</c>, the stated type; <c>inferred</c>, the
        ///     inferred one.
        /// </summary>
        public const string ParameterTypeIncompatible = "Report.ParameterTypeIncompatible";

        /// <summary>
        ///     A parameter's stated entity is not the entity whose key its comparison reads.
        ///     Arguments: <c>pointer</c>; <c>key</c>, the parameter's key; <c>entity</c>, the stated
        ///     entity; <c>inferred</c>, the implied one.
        /// </summary>
        public const string ParameterEntityIncompatible = "Report.ParameterEntityIncompatible";

        /// <summary>
        ///     The query engine refuses an expression of the document, or the statement the document
        ///     compiles to. Arguments: <c>pointer</c>, the member whose text the span indexes;
        ///     <c>code</c>, the engine's diagnostic code; <c>start</c> and <c>length</c>, the span
        ///     within that member's text; and the diagnostic's own arguments.
        /// </summary>
        public const string InvalidExpression = "Report.InvalidExpression";

        /// <summary>
        ///     No expression of the document changed, so it keeps the query language version it is
        ///     stored under, and this server does not compile that version. Arguments:
        ///     <c>pointer</c>, empty; <c>version</c>, the stored version.
        /// </summary>
        public const string QueryexVersionUnsupported = "Report.QueryexVersionUnsupported";

        /// <summary>
        ///     A code that starts with a composed feature's name and a dot is reserved to that feature's
        ///     standard reports. Argument: <c>prefix</c>, the reserved prefix.
        /// </summary>
        public const string CodeReserved = "Report.CodeReserved";

        /// <summary>
        ///     A dashboard's widget shows the report, so it cannot be deleted. Arguments:
        ///     <c>dashboards</c>, the titles of up to five such dashboards the caller can read, and
        ///     <c>others</c>, the count of the rest.
        /// </summary>
        public const string InUse = "Report.InUse";

        /// <summary>
        ///     A run binds no value to a required parameter: the request sends none and the parameter
        ///     has no default, or the request sends null. Reported at <c>arguments.&lt;key&gt;</c>.
        ///     Argument: <c>key</c>, the parameter's key.
        /// </summary>
        public const string ArgumentRequired = "Report.ArgumentRequired";

        /// <summary>
        ///     A run's argument does not convert to its parameter's type. Reported at
        ///     <c>arguments.&lt;key&gt;</c>. Arguments: <c>key</c>, the parameter's key; <c>type</c>,
        ///     the parameter's type as a document spells it, such as <c>Date</c>.
        /// </summary>
        public const string ArgumentInvalid = "Report.ArgumentInvalid";

        /// <summary>
        ///     A measure of the report divided by zero or overflowed, which fails the whole run.
        ///     Arguments: <c>reason</c>, <c>divide-by-zero</c> or <c>overflow</c>; <c>pointer</c>, the
        ///     failing measure's member, empty when the database raised it; and, when the server
        ///     evaluated the failing cell, <c>row</c> and <c>column</c>, its captions on each axis.
        /// </summary>
        public const string MeasureFailed = "Report.MeasureFailed";
    }
}

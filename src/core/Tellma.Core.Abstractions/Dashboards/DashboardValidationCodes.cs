// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Dashboards
{
    /// <summary>The codes a dashboard's save is refused with, each a resource key the client renders with the error's arguments.</summary>
    public static class DashboardValidationCodes
    {
        /// <summary>
        ///     A dashboard's or a widget's refresh interval is outside its range, from the configured
        ///     minimum to 1,440 minutes. Argument: <c>min</c>, the configured minimum.
        /// </summary>
        public const string RefreshOutOfRange = "Dashboard.RefreshOutOfRange";

        /// <summary>
        ///     The parameters document is not a list of parameters: it does not parse, exceeds 32 KB, or
        ///     an item has an unknown member, lacks its key or type, or names a type outside the report
        ///     parameters' vocabulary. Arguments: <c>index</c>, the item's zero-based index, and
        ///     <c>position</c>, its one-based position, both absent when the whole document is at fault.
        /// </summary>
        public const string ParametersInvalid = "Dashboard.ParametersInvalid";

        /// <summary>The dashboard declares more parameters than it may. Argument: <c>max</c>, the most it may declare.</summary>
        public const string TooManyParameters = "Dashboard.TooManyParameters";

        /// <summary>
        ///     A parameter's key is not a letter followed by up to 63 letters, digits and underscores.
        ///     Arguments: <c>index</c>, the parameter's zero-based index; <c>position</c>, its one-based position.
        /// </summary>
        public const string ParameterKeyInvalid = "Dashboard.ParameterKeyInvalid";

        /// <summary>Two parameters' keys differ only in case, or not at all. Arguments: <c>index</c>, the later parameter's zero-based index; <c>position</c>, its one-based position.</summary>
        public const string ParameterKeyDuplicate = "Dashboard.ParameterKeyDuplicate";

        /// <summary>
        ///     A parameter names an entity though it is not numeric, or names an entity that is no
        ///     top-level entity serving queries. Arguments: <c>index</c>, the parameter's zero-based index;
        ///     <c>position</c>, its one-based position.
        /// </summary>
        public const string ParameterEntityInvalid = "Dashboard.ParameterEntityInvalid";

        /// <summary>
        ///     A parameter's display or format breaks a rule of report parameters' displays.
        ///     Arguments: <c>index</c>, the parameter's zero-based index; <c>position</c>, its one-based
        ///     position; <c>rule</c>, the rule broken:
        ///     <c>display</c>, a display or format its type does not take; <c>enum-source</c>, an enum
        ///     display without exactly one source of labels; <c>unknown-enum</c>, a named enum that
        ///     does not exist; <c>choice</c>, an inline choice that is malformed.
        /// </summary>
        public const string ParameterDisplayInvalid = "Dashboard.ParameterDisplayInvalid";

        /// <summary>A widget's type is not registered. Argument: <c>type</c>, the type as saved.</summary>
        public const string WidgetTypeUnknown = "Dashboard.WidgetTypeUnknown";

        /// <summary>
        ///     A widget's report does not suit its type: a report widget names neither or both of a
        ///     stored report and a coded report's key, or another type names either.
        /// </summary>
        public const string WidgetSubjectInvalid = "Dashboard.WidgetSubjectInvalid";

        /// <summary>
        ///     A widget's coded report key is malformed, or a key the save adds or changes names no
        ///     coded report.
        /// </summary>
        public const string ReportKeyInvalid = "Dashboard.ReportKeyInvalid";

        /// <summary>
        ///     The saver may not see the report a widget the save adds or changes shows: the stored
        ///     report is not one they read directly, or they lack the coded report's securable.
        /// </summary>
        public const string ReportInvisible = "Dashboard.ReportInvisible";

        /// <summary>A widget lies outside the grid: its columns past the twelfth, its height outside 1 to 24 rows, or its row outside 0 to 1,000.</summary>
        public const string WidgetOutOfGrid = "Dashboard.WidgetOutOfGrid";

        /// <summary>Two widgets overlap. Arguments: <c>other</c>, the zero-based index of the earlier widget it overlaps; <c>otherPosition</c>, that widget's one-based position.</summary>
        public const string WidgetsOverlap = "Dashboard.WidgetsOverlap";

        /// <summary>
        ///     A widget's settings do not bind to its type's settings: they do not parse, exceed 8 KB,
        ///     hold an unknown member, break a declared rule, or a binding holds other than exactly one
        ///     of its members; or a type without settings holds any.
        /// </summary>
        public const string SettingsInvalid = "Dashboard.SettingsInvalid";

        /// <summary>
        ///     A report widget's binding names no parameter of its report, or binds one to no
        ///     parameter of the dashboard. Argument: <c>key</c>, the report parameter's key, or
        ///     <c>parameter</c>, the dashboard parameter's key.
        /// </summary>
        public const string BindingUnknown = "Dashboard.BindingUnknown";

        /// <summary>
        ///     A dashboard parameter feeds a report parameter of another type, or of another entity.
        ///     Argument: <c>key</c>, the report parameter's key.
        /// </summary>
        public const string BindingTypeMismatch = "Dashboard.BindingTypeMismatch";

        /// <summary>A fixed value does not convert to its report parameter's type. Argument: <c>key</c>, the report parameter's key.</summary>
        public const string BindingValueInvalid = "Dashboard.BindingValueInvalid";

        /// <summary>
        ///     A report parameter that is required and has no default is neither bound to a fixed
        ///     value nor fed by a required dashboard parameter. Arguments: <c>key</c>, the report
        ///     parameter's key; <c>label</c>, its label in the request's content slot, or its key.
        /// </summary>
        public const string WidgetParameterRequired = "Dashboard.WidgetParameterRequired";
    }
}

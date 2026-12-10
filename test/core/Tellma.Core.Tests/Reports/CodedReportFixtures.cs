// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.CodeAnalysis;
using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Tests.Crud;

namespace Tellma.Core.Tests.Reports
{
    // The coded reports' composition fixtures: classes the platform reads by reflection and never
    // runs, so each method answers a task that fails if it ever is.

    /// <summary>The well-declared reports' arguments: every supported shape of parameter.</summary>
    /// <param name="AsOf">A required date the report's method defaults.</param>
    /// <param name="Gadget">An entity's key.</param>
    /// <param name="Share">A decimal shown as a percentage, with its own label key.</param>
    /// <param name="State">A text picked from choices.</param>
    /// <param name="Note">A text without an attribute.</param>
    public sealed record ExposureArguments(
        [property: ReportParameter(required: true, hasDefault: true)] DateOnly? AsOf,
        [property: ReportParameter(required: false, hasDefault: false, Entity = "sm.SmGadget")] long? Gadget,
        [property: ReportParameter(required: false, hasDefault: false, LabelKey = "Sm_Share", Display = "percent", Decimals = 1, Grouping = ReportGrouping.Off)] decimal? Share,
        [property: ReportParameter(required: false, hasDefault: false, Display = "enum", ChoiceValues = ["open", "closed"], ChoiceLabelKeys = ["Sm_Open", "Sm_Closed"])] string? State,
        string? Note);

    /// <summary>A report's arguments with no parameter.</summary>
    public sealed record NoArguments;

    /// <summary>The well-declared reports: one exported by its own action, one by the platform.</summary>
    [ApiRoute("sm-reports")]
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "The fixture's actions are instance methods by contract.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "The signature is what the fixture declares; the platform reads it, never runs it.")]
    public sealed class SmReports
    {
        /// <summary>A summary exported by its own action.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">The cancellation token.</param>
        /// <returns>The result.</returns>
        [ApiAction("exposure", Resource = "sm.Exposure", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-exposure", "Sm_Exposure", ReportKind.Summary, ExportAction = nameof(ExportExposureAsync), DescriptionKey = "Sm_Exposure_Description")]
        public Task<ReportResult> ExposureAsync(ExposureArguments arguments, CancellationToken cancellationToken = default)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>The summary's own export.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">The cancellation token.</param>
        /// <returns>The workbook.</returns>
        [ApiAction("export-exposure", Resource = "sm.Exposure", Action = "Read", Mutation = false, Idempotent = true, Long = true, Mcp = McpExposure.Hidden)]
        public Task<ExportOutcome> ExportExposureAsync(ExposureArguments arguments, CancellationToken cancellationToken = default)
        {
            return Fixture.Never<ExportOutcome>();
        }

        /// <summary>A list without parameters, exported by the platform.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("aging", Resource = "sm.Aging", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-aging", "Sm_Aging", ReportKind.List)]
        public Task<ReportResult> AgingAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }
    }

    /// <summary>Report actions that break where a report may sit or the action's contract.</summary>
    [ApiRoute("sm-misplaced")]
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "The fixture's actions are instance methods by contract.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "The signature is what the fixture declares; the platform reads it, never runs it.")]
    public sealed class MisplacedReports
    {
        /// <summary>Answers a report result without declaring a report.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("undeclared", Resource = "sm.Misplaced", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        public Task<ReportResult> UndeclaredAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>A member-only report.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("member-only", MemberOnly = true, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-member-only", "Sm_MemberOnly", ReportKind.List)]
        public Task<ReportResult> MemberOnlyAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>A report action that writes, is not idempotent, is not long, takes no body and answers no report result.</summary>
        /// <returns>A task.</returns>
        [ApiAction("broken", Resource = "sm.Misplaced", Action = "Read")]
        [CodedReport("sm-broken", "Sm_Broken", ReportKind.List)]
        public Task<int> BrokenAsync()
        {
            return Fixture.Never<int>();
        }

        /// <summary>A report on a method no action describes.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [CodedReport("sm-stray", "Sm_Stray", ReportKind.List)]
        public Task<ReportResult> StrayAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }
    }

    /// <summary>A stack companion declaring a report.</summary>
    /// <typeparam name="TGadget">The gadget leaf.</typeparam>
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "The fixture's actions are instance methods by contract.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "The signature is what the fixture declares; the platform reads it, never runs it.")]
    public sealed class ReportingCompanion<TGadget>
        where TGadget : SmGadget
    {
        /// <summary>A report on a companion.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("gadget-report", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-gadget-report", "Sm_GadgetReport", ReportKind.List)]
        public Task<ReportResult> ReportAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }
    }

    /// <summary>Reports whose keys are malformed, reserved, another feature's entity's path, or repeated.</summary>
    [ApiRoute("sm-keys")]
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "The fixture's actions are instance methods by contract.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "The signature is what the fixture declares; the platform reads it, never runs it.")]
    public sealed class KeyedReports
    {
        /// <summary>A key of one word.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("one-word", Resource = "sm.Keys", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("exposure", "Sm_Keys", ReportKind.List)]
        public Task<ReportResult> OneWordAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>A key the client's pages reserve.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("reserved", Resource = "sm.Keys", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("signed-out", "Sm_Keys", ReportKind.List)]
        public Task<ReportResult> ReservedAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>A key that is Core's support requests' path.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("entity-path", Resource = "sm.Keys", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("support-requests", "Sm_Keys", ReportKind.List)]
        public Task<ReportResult> EntityPathAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>A key a registration repeats.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("repeated", Resource = "sm.Keys", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-repeated", "Sm_Keys", ReportKind.List)]
        public Task<ReportResult> RepeatedAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }
    }

    /// <summary>Arguments that are no positional record.</summary>
    public sealed class ClassArguments
    {
        /// <summary>A member.</summary>
        public int? Value { get; init; }
    }

    /// <summary>Arguments whose members break a parameter's rules.</summary>
    /// <param name="Count">A value type that cannot be omitted.</param>
    /// <param name="Tags">A type no parameter holds.</param>
    /// <param name="Renamed">A member renamed on the wire.</param>
    /// <param name="Name">A text naming an entity.</param>
    /// <param name="Shown">An unknown display.</param>
    /// <param name="Styled">An unknown date style.</param>
    /// <param name="Picked">Choices without their labels.</param>
    /// <param name="Dated">A display that does not suit a number.</param>
    /// <param name="Owner">An entity no picker reads.</param>
    public sealed record BrokenArguments(
        int Count,
        int[]? Tags,
        [property: JsonPropertyName("other")] string? Renamed,
        [property: ReportParameter(required: false, hasDefault: false, Entity = "sm.SmGadget")] string? Name,
        [property: ReportParameter(required: false, hasDefault: false, Display = "sparkline")] int? Shown,
        [property: ReportParameter(required: false, hasDefault: false, DateStyle = "short")] DateOnly? Styled,
        [property: ReportParameter(required: false, hasDefault: false, ChoiceValues = ["a"])] string? Picked,
        [property: ReportParameter(required: false, hasDefault: false, Display = "date")] int? Dated,
        [property: ReportParameter(required: false, hasDefault: false, Entity = "sm.Nothing")] int? Owner)
    {
        /// <summary>A member that is no constructor parameter.</summary>
        public string? Extra { get; init; }
    }

    /// <summary>Arguments whose keys differ only in case.</summary>
    /// <param name="Code">A key.</param>
    /// <param name="code">The same key in another case.</param>
    [SuppressMessage("Naming", "CA1708:Identifiers should differ by more than case", Justification = "The fixture's keys differ only in case on purpose.")]
    [SuppressMessage("Style", "IDE1006:Naming Styles", Justification = "The fixture's keys differ only in case on purpose.")]
    public sealed record CaseArguments(string? Code, string? code);

    /// <summary>Arguments of one parameter more than a report takes.</summary>
    /// <param name="P1">A parameter.</param>
    /// <param name="P2">A parameter.</param>
    /// <param name="P3">A parameter.</param>
    /// <param name="P4">A parameter.</param>
    /// <param name="P5">A parameter.</param>
    /// <param name="P6">A parameter.</param>
    /// <param name="P7">A parameter.</param>
    /// <param name="P8">A parameter.</param>
    /// <param name="P9">A parameter.</param>
    /// <param name="P10">A parameter.</param>
    /// <param name="P11">A parameter.</param>
    /// <param name="P12">A parameter.</param>
    /// <param name="P13">A parameter.</param>
    /// <param name="P14">A parameter.</param>
    /// <param name="P15">A parameter.</param>
    /// <param name="P16">A parameter.</param>
    /// <param name="P17">A parameter.</param>
    /// <param name="P18">A parameter.</param>
    /// <param name="P19">A parameter.</param>
    /// <param name="P20">A parameter.</param>
    /// <param name="P21">A parameter.</param>
    public sealed record ManyArguments(
        int? P1,
        int? P2,
        int? P3,
        int? P4,
        int? P5,
        int? P6,
        int? P7,
        int? P8,
        int? P9,
        int? P10,
        int? P11,
        int? P12,
        int? P13,
        int? P14,
        int? P15,
        int? P16,
        int? P17,
        int? P18,
        int? P19,
        int? P20,
        int? P21);

    /// <summary>Arguments whose key is no parameter key: it is not ASCII.</summary>
    /// <param name="Größe">A key with letters outside ASCII.</param>
    public sealed record AccentedArguments(int? Größe);

    /// <summary>The gadget's own service, deriving the suite's, with a report action of its own.</summary>
    /// <param name="factory">The pipeline factory.</param>
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "The fixture's actions are instance methods by contract.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "The signature is what the fixture declares; the platform reads it, never runs it.")]
    public sealed class ReportingGadgetService(IEntityPipelineFactory factory) : GadgetService<SmGadget>(factory)
    {
        /// <summary>A report on the entity's own service, secured by the gadget's resource and an action of its own.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("gadget-totals", Action = "Totals", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-gadget-totals", "Sm_GadgetTotals", ReportKind.Summary)]
        public Task<ReportResult> TotalsAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }
    }

    /// <summary>Reports whose arguments break their rules, and exports that break theirs.</summary>
    [ApiRoute("sm-broken")]
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "The fixture's actions are instance methods by contract.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "The signature is what the fixture declares; the platform reads it, never runs it.")]
    public sealed class BrokenReports
    {
        /// <summary>Arguments that are a class.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("class", Resource = "sm.Broken", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-class", "Sm_Class", ReportKind.List)]
        public Task<ReportResult> ClassAsync(ClassArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>Arguments whose members break the rules.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("members", Resource = "sm.Broken", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-members", "Sm_Members", ReportKind.List)]
        public Task<ReportResult> MembersAsync(BrokenArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>Arguments whose keys differ only in case.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("cases", Resource = "sm.Broken", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-cases", "Sm_Cases", ReportKind.List)]
        public Task<ReportResult> CasesAsync(CaseArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>Arguments of one parameter more than a report takes.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("many", Resource = "sm.Broken", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-many", "Sm_Many", ReportKind.List)]
        public Task<ReportResult> ManyAsync(ManyArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>Arguments whose key is no parameter key.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("accented", Resource = "sm.Broken", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-accented", "Sm_Accented", ReportKind.List)]
        public Task<ReportResult> AccentedAsync(AccentedArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>A report exported through a method that is no action.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("unexported", Resource = "sm.Broken", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-unexported", "Sm_Unexported", ReportKind.List, ExportAction = nameof(NotAnAction))]
        public Task<ReportResult> UnexportedAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>A report exported through an action that breaks the export's contract.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        [ApiAction("misexported", Resource = "sm.Broken", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("sm-misexported", "Sm_Misexported", ReportKind.List, ExportAction = nameof(BadExportAsync))]
        public Task<ReportResult> MisexportedAsync(NoArguments arguments)
        {
            return Fixture.Never<ReportResult>();
        }

        /// <summary>No action.</summary>
        /// <returns>A task.</returns>
        public Task NotAnAction()
        {
            return Task.CompletedTask;
        }

        /// <summary>An export that writes, is shown to agents, answers no workbook, takes other arguments and another securable.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>A count.</returns>
        [ApiAction("bad-export", Resource = "sm.Other", Action = "Read")]
        public Task<int> BadExportAsync(ExposureArguments arguments)
        {
            return Fixture.Never<int>();
        }
    }

    /// <summary>The fixtures' method bodies.</summary>
    internal static class Fixture
    {
        /// <summary>A task that fails: the fixtures' methods are read, never run.</summary>
        /// <typeparam name="T">The task's result.</typeparam>
        /// <returns>The failed task.</returns>
        public static Task<T> Never<T>()
        {
            return Task.FromException<T>(new NotSupportedException("The fixture's methods are read by the composition, never run."));
        }
    }
}

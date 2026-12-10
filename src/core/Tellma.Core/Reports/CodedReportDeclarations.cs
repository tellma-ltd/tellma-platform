// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Reflection;
using System.Text.RegularExpressions;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Composition;
using Tellma.Core.Composition.Checks;
using Tellma.Core.Crud;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.2: the registry's contents and every refusal of core.coded-reports. The actions
    // are read from the stack registry's descriptors, never from the attributes alone, so a report
    // action is exactly the action the invoker runs; the registrations are read from the composition
    // record. A report the gate refuses for any reason (its key, its parameters, its export, a
    // companion, member-only or the action's contract) stays out of the list, the lookups and the
    // interceptor, so a composition that skips the gate never publishes or runs it.
    /// <summary>The coded reports of a composition, as declared, with the problems of their declarations.</summary>
    internal sealed partial class CodedReportDeclarations
    {
        /// <summary>The longest a key may be: the dashboards' report-key column's width.</summary>
        public const int MaxKeyLength = 64;

        /// <summary>The reports, the actions' first, in the stack registry's order, then the registrations.</summary>
        private readonly List<CodedReportDescriptor> _reports = [];

        /// <summary>Each report by its key: a repeated key's first declaration.</summary>
        private readonly Dictionary<string, CodedReportDescriptor> _byKey = new(StringComparer.Ordinal);

        /// <summary>Each report action's report, by the stack registry's own descriptor.</summary>
        private readonly Dictionary<ApiActionDescriptor, CodedReportDescriptor> _byAction = new(ReferenceEqualityComparer.Instance);

        /// <summary>Each report action, by its report's key; a registration has none.</summary>
        private readonly Dictionary<string, ApiActionDescriptor> _actions = new(StringComparer.Ordinal);

        /// <summary>Each custom export action, by its report's key.</summary>
        private readonly Dictionary<string, ApiActionDescriptor> _exports = new(StringComparer.Ordinal);

        /// <summary>Each custom export action's report, by the stack registry's own descriptor.</summary>
        private readonly Dictionary<ApiActionDescriptor, CodedReportDescriptor> _byExport = new(ReferenceEqualityComparer.Instance);

        /// <summary>Every API action the registry describes, by the class it is reached through and its method's name.</summary>
        private readonly Dictionary<(Type Handler, string Method), ActionSite> _sites = [];

        /// <summary>The problems found.</summary>
        private readonly List<CompositionProblem> _problems = [];

        /// <summary>Each declaration, in declaration order: judged one by one, then by its key, then listed unless refused.</summary>
        private readonly List<Declaration> _declarations = [];

        /// <summary>Creates empty contents.</summary>
        /// <param name="stacks">The stack registry.</param>
        /// <param name="validator">The documents' validator.</param>
        private CodedReportDeclarations(StackRegistry stacks, ReportValidator validator)
        {
            Stacks = stacks;
            Validator = validator;
        }

        /// <summary>The reports, the actions' first, in the stack registry's order, then the registrations in realisation order.</summary>
        public IReadOnlyList<CodedReportDescriptor> Reports => _reports;

        /// <summary>Each report by its key.</summary>
        public IReadOnlyDictionary<string, CodedReportDescriptor> ByKey => _byKey;

        /// <summary>Each report action's report, by the stack registry's own descriptor.</summary>
        public IReadOnlyDictionary<ApiActionDescriptor, CodedReportDescriptor> ByAction => _byAction;

        /// <summary>Each report action, by its report's key; a report a feature registered without an action has none.</summary>
        public IReadOnlyDictionary<string, ApiActionDescriptor> Actions => _actions;

        /// <summary>Each custom export action, by its report's key.</summary>
        public IReadOnlyDictionary<string, ApiActionDescriptor> Exports => _exports;

        /// <summary>Each custom export action's report, by the stack registry's own descriptor.</summary>
        public IReadOnlyDictionary<ApiActionDescriptor, CodedReportDescriptor> ByExport => _byExport;

        /// <summary>The problems of the declarations.</summary>
        public IReadOnlyList<CompositionProblem> Problems => _problems;

        /// <summary>The stack registry.</summary>
        private StackRegistry Stacks { get; }

        /// <summary>The documents' validator.</summary>
        private ReportValidator Validator { get; }

        /// <summary>Reads every coded report of a composition and judges its declaration.</summary>
        /// <param name="record">The realised composition, whose features registered reports without an action.</param>
        /// <param name="stacks">The stack registry, which describes every API action.</param>
        /// <param name="validator">The documents' validator, which judges the parameters' entities, displays and formats.</param>
        /// <returns>The contents.</returns>
        public static CodedReportDeclarations Build(TellmaCompositionRecord record, StackRegistry stacks, ReportValidator validator)
        {
            ArgumentNullException.ThrowIfNull(record);
            ArgumentNullException.ThrowIfNull(stacks);
            ArgumentNullException.ThrowIfNull(validator);
            CodedReportDeclarations contents = new(stacks, validator);

            // --- Every API action, then the [CodedReport] methods no action describes, then the registrations, then the keys ---
            List<ActionSite> sites = contents.Sites();
            foreach (ActionSite site in sites)
            {
                contents.ReadAction(site);
            }

            contents.RefuseUndescribed(sites);
            foreach (ContributedCodedReport contributed in record.CodedReports)
            {
                contents.ReadRegistration(contributed);
            }

            contents.CheckKeys();
            contents.List();
            return contents;
        }

        /// <summary>A coded report key's grammar: lower-case words of letters and digits, the first starting with a letter, joined by single hyphens, at least two.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex(@"\A[a-z][a-z0-9]*(?:-[a-z0-9]+)+\z", RegexOptions.CultureInvariant)]
        private static partial Regex KeyPattern();

        /// <summary>
        ///     The API actions a coded report may be declared on or exported by: each stack's service's
        ///     and companions' actions, then each routed service's. A child query surface's actions are
        ///     the platform's own exports, which declare no report.
        /// </summary>
        /// <returns>The sites, in the stack registry's order.</returns>
        private List<ActionSite> Sites()
        {
            List<ActionSite> sites = [];
            foreach (StackDescriptor stack in Stacks.Stacks)
            {
                foreach (ApiActionDescriptor action in stack.Actions.OfType<ApiActionDescriptor>())
                {
                    if (Stacks.MethodOf(action) is ActionMethod method)
                    {
                        // A companion is reached through its own class; the service through the stack's.
                        bool run = string.Equals(stack.Resource, CoreResources.Report, StringComparison.Ordinal) && string.Equals(action.Name, ReportService.RunAction, StringComparison.Ordinal);
                        sites.Add(new ActionSite(action, method, $"{stack.ResourceSegment}/{action.Name}", stack.Feature, Companion: method.Handler != stack.ServiceType, run));
                    }
                }
            }

            foreach (ApiServiceDescriptor service in Stacks.Services)
            {
                foreach (ApiActionDescriptor action in service.Actions)
                {
                    if (Stacks.MethodOf(action) is ActionMethod method)
                    {
                        sites.Add(new ActionSite(action, method, $"{service.Route}/{action.Name}", service.Feature, Companion: false, Run: false));
                    }
                }
            }

            foreach (ActionSite site in sites)
            {
                _ = _sites.TryAdd((site.Method.Handler, site.Method.Method.Name), site);
            }

            return sites;
        }

        /// <summary>One API action: a report action when it declares a report, else refused when it answers a report result.</summary>
        /// <param name="site">The action.</param>
        private void ReadAction(ActionSite site)
        {
            ApiActionDescriptor action = site.Action;
            string described = $"The API action '{site.Route}' ({ActionMethods.Describe(site.Method.Handler, site.Method.Method)})";
            CodedReportAttribute? coded = site.Method.Method.GetCustomAttribute<CodedReportAttribute>(inherit: true);

            // --- No report: only the reports' run answers a report result without declaring one ---
            if (coded is null)
            {
                if (action.ResultType == typeof(ReportResult) && !site.Run)
                {
                    Report(
                        $"{described} returns a report result but declares no coded report, so no launcher, client metadata or export knows it.",
                        "Declare the report with [CodedReport(key, titleKey, kind)] on the action, or return something other than a ReportResult from an action the client fetches through a report's run hatch.");
                }

                return;
            }

            // --- Where a report action may sit: not on a companion, which every stack projects, and not member-only ---
            Declaration declaration = new(coded.Key, described, site.Feature);
            _declarations.Add(declaration);
            if (site.Companion)
            {
                Report(
                    $"{described} declares the coded report '{coded.Key}' on a stack companion, which every stack it joins projects, so the key would name one report per stack.",
                    "Declare the report action on a routed service ([ApiRoute]) or on the entity's own service.");
                return;
            }

            if (action.Securable is not SecurableRef securable)
            {
                Report(
                    $"{described} declares the coded report '{coded.Key}' but is member-only, so it has no securable a role grants and the launcher gates it by.",
                    "Remove MemberOnly, and name the report's securable with Resource and Action.");
                return;
            }

            // --- The action contract: read-only, idempotent, long, one body record, a report result ---
            List<string> broken = [];
            if (action.Mutation)
            {
                broken.Add("Mutation = false");
            }

            if (!action.Idempotent)
            {
                broken.Add("Idempotent = true");
            }

            if (!action.Long)
            {
                broken.Add("Long = true");
            }

            if (action.RequestType is null)
            {
                broken.Add("one body, its arguments record");
            }

            if (action.ResultType != typeof(ReportResult))
            {
                broken.Add("the result Task<ReportResult>");
            }

            if (broken.Count > 0)
            {
                Report(
                    $"{described} declares the coded report '{coded.Key}' but breaks the report action's contract: it lacks {string.Join(", ", broken)}.",
                    "Declare the action [ApiAction(name, Resource = ..., Action = ..., Mutation = false, Idempotent = true, Long = true)] returning Task<ReportResult>, taking the report's arguments record as its body.");
                return;
            }

            // --- The parameters, then the export: the report is listed only if neither adds a problem ---
            int problems = _problems.Count;
            IReadOnlyList<CodedReportParameter> parameters = CodedReportArguments.Read(action.RequestType!, coded.Key, coded.TitleKey, Validator, _problems);
            (CodedReportExport export, string? exportRoute, ApiActionDescriptor? exportAction) = coded.ExportAction is string name
                ? Export(coded.Key, (site.Method.Handler, name), action.RequestType!, securable)
                : (CodedReportExport.Platform, null, null);
            if (_problems.Count == problems)
            {
                declaration.Report = new(
                    coded.Key, site.Feature, site.Route, securable, coded.Kind, coded.TitleKey, coded.DescriptionKey, parameters, export, exportRoute);
                declaration.Action = action;
                declaration.Export = exportAction;
            }
        }

        /// <summary>Refuses a <see cref="CodedReportAttribute" /> on a method of a service or companion that no API action describes.</summary>
        /// <param name="sites">The API actions.</param>
        private void RefuseUndescribed(IReadOnlyList<ActionSite> sites)
        {
            // --- Every class an action is reached through: each stack's service, each companion, each routed service ---
            HashSet<Type> handlers = [.. sites.Select(static site => site.Method.Handler), .. Stacks.Stacks.Select(static stack => stack.ServiceType), .. Stacks.Services.Select(static service => service.ServiceType)];
            foreach (Type handler in handlers)
            {
                foreach (MethodInfo method in handler.GetMethods(BindingFlags.Public | BindingFlags.Instance)
                    .Where(method => method.IsDefined(typeof(CodedReportAttribute), inherit: true) && !_sites.ContainsKey((handler, method.Name))))
                {
                    Report(
                        $"The method {ActionMethods.Describe(handler, method)} declares a coded report but is no API action the platform runs.",
                        "Declare the report on a method marked [ApiAction] as well, or remove [CodedReport].");
                }
            }
        }

        /// <summary>A report a feature registered without an action.</summary>
        /// <param name="contributed">The registration.</param>
        private void ReadRegistration(ContributedCodedReport contributed)
        {
            CodedReportContributionItem item = contributed.Item;
            string feature = contributed.Owner.Name;
            Declaration declaration = new(item.Key, $"The registration of the feature '{feature}'", feature);
            _declarations.Add(declaration);

            // --- The parameters, then the export: the report is listed only if neither adds a problem ---
            int problems = _problems.Count;
            IReadOnlyList<CodedReportParameter> parameters = CodedReportArguments.Read(item.ArgumentsType, item.Key, item.TitleKey, Validator, _problems);
            (CodedReportExport export, string? exportRoute, ApiActionDescriptor? exportAction) = item.ExportAction is (Type handler, string method)
                ? Export(item.Key, (handler, method), item.ArgumentsType, item.Securable)
                : (CodedReportExport.None, null, null);
            if (_problems.Count == problems)
            {
                declaration.Report = new(item.Key, feature, null, item.Securable, item.Kind, item.TitleKey, item.DescriptionKey, parameters, export, exportRoute);
                declaration.Export = exportAction;
            }
        }

        /// <summary>A report's custom export: an API action with the report's arguments and securable, returning an export outcome.</summary>
        /// <param name="report">The report's key.</param>
        /// <param name="named">The class the action is reached through, and its method's name.</param>
        /// <param name="arguments">The report's arguments record.</param>
        /// <param name="securable">The report's securable.</param>
        /// <returns>A custom export, the action's route and the action; a custom export without either when the action is refused.</returns>
        private (CodedReportExport Export, string? Route, ApiActionDescriptor? Action) Export(string report, (Type Handler, string Method) named, Type arguments, SecurableRef securable)
        {
            string method = $"{TypeDisplay.Qualified(named.Handler)}.{named.Method}";

            // --- An API action the registry describes ---
            if (!_sites.TryGetValue(named, out ActionSite? site))
            {
                Report(
                    $"The coded report '{report}' exports through {method}, which is no API action the platform runs.",
                    "Name a method marked [ApiAction] on a routed service or the report action's own class, which the composition registers.");
                return (CodedReportExport.Custom, null, null);
            }

            // --- The export action's contract, and the report's arguments and securable ---
            ApiActionDescriptor action = site.Action;
            List<string> broken = [];
            if (action.Mutation || !action.Idempotent || !action.Long)
            {
                broken.Add("is not declared Mutation = false, Idempotent = true and Long = true");
            }

            if (action.Mcp != McpExposure.Hidden)
            {
                broken.Add("is not hidden from the agents' tools");
            }

            if (action.ResultType != typeof(ExportOutcome))
            {
                broken.Add("does not return an ExportOutcome");
            }

            if (action.RequestType != arguments)
            {
                broken.Add($"does not take the report's arguments, {TypeDisplay.Qualified(arguments)}");
            }

            if (action.Securable != securable)
            {
                broken.Add($"is not secured by the report's resource and action, {securable.Resource} and {securable.Action}");
            }

            if (broken.Count > 0)
            {
                Report(
                    $"The coded report '{report}' exports through the API action '{site.Route}' ({method}), which {string.Join("; ", broken)}.",
                    "Declare the export action [ApiAction(name, Resource = <the report's>, Action = <the report's>, Mutation = false, Idempotent = true, Long = true, Mcp = McpExposure.Hidden)] returning Task<ExportOutcome>, taking the report's arguments record.");
                return (CodedReportExport.Custom, null, null);
            }

            return (CodedReportExport.Custom, site.Route, action);
        }

        /// <summary>
        ///     Every key: well formed, at most 64 characters, not a path the platform's routes
        ///     reserve or another feature's entity's segment, and declared once. A declaration whose
        ///     key breaks a rule is refused, and every declaration of a repeated key is.
        /// </summary>
        private void CheckKeys()
        {
            // --- The words a first segment may not be: the routing's, and new ---
            HashSet<string> reserved = new(
                [.. TellmaRoutes.ServerFirstSegments, .. TellmaRoutes.ServerTenantSegments, .. TellmaRoutes.SpaFirstSegments, .. TellmaRoutes.SpaTenantSegments, TellmaRoutes.NewSegment],
                StringComparer.Ordinal);
            foreach (Declaration declaration in _declarations)
            {
                (string key, string declarer, string feature) = (declaration.Key, declaration.Declarer, declaration.Feature);
                if (key.Length > MaxKeyLength || !KeyPattern().IsMatch(key))
                {
                    declaration.Refused = true;
                    Report(
                        $"{declarer} declares the coded report '{key}', whose key is not lower-case words of letters and digits joined by single hyphens, at most {MaxKeyLength} characters.",
                        "Key the report as at least two words joined by hyphens, starting with a letter, such as 'acme-credit-exposure'.");
                }
                else if (reserved.Contains(key))
                {
                    declaration.Refused = true;
                    Report($"{declarer} declares the coded report '{key}', whose key is a path the platform's routes reserve.", "Choose another key, such as one starting with the feature's name.");
                }
                else if (Stacks.Stacks.FirstOrDefault(stack => string.Equals(stack.ResourceSegment, key, StringComparison.Ordinal)) is StackDescriptor stack
                    && !string.Equals(stack.Feature, feature, StringComparison.Ordinal))
                {
                    declaration.Refused = true;
                    Report(
                        $"{declarer} declares the coded report '{key}', whose key is the path of the entity {stack.Resource} of the feature '{stack.Feature}'.",
                        "Choose another key, such as one starting with the feature's name.");
                }
            }

            // --- Each key once: no declaration of a repeated key is listed, since none is the report the key names ---
            foreach (IGrouping<string, Declaration> clash in _declarations
                .GroupBy(static declaration => declaration.Key, StringComparer.Ordinal)
                .Where(static group => group.Count() > 1))
            {
                foreach (Declaration declaration in clash)
                {
                    declaration.Refused = true;
                }

                Report(
                    $"The coded report '{clash.Key}' is declared more than once: {string.Join("; ", clash.Select(static declaration => declaration.Declarer))}.",
                    "Declare each coded report once, under a key of its own.");
            }
        }

        /// <summary>Lists every report whose declaration nothing refused, and indexes it, its report action and its export action.</summary>
        private void List()
        {
            foreach (Declaration declaration in _declarations.Where(static declaration => !declaration.Refused))
            {
                if (declaration.Report is CodedReportDescriptor report)
                {
                    _reports.Add(report);
                    _byKey.Add(report.Key, report);
                    if (declaration.Action is ApiActionDescriptor action)
                    {
                        _byAction.Add(action, report);
                        _actions.Add(report.Key, action);
                    }

                    // An export action serves one report: its arguments record is the report's own.
                    if (declaration.Export is ApiActionDescriptor export && _byExport.TryAdd(export, report))
                    {
                        _exports.Add(report.Key, export);
                    }
                }
            }
        }

        /// <summary>Adds a coded-report problem.</summary>
        /// <param name="problem">What is wrong.</param>
        /// <param name="fix">The remedy.</param>
        private void Report(string problem, string fix)
        {
            _problems.Add(new CompositionProblem(CoreCheckNames.CodedReports, problem, fix));
        }

        /// <summary>One declaration of a coded report: what declared it, and the report unless its declaration was refused.</summary>
        /// <param name="key">The report's key.</param>
        /// <param name="declarer">What declared it, as a problem names it.</param>
        /// <param name="feature">The feature that declared it.</param>
        private sealed class Declaration(string key, string declarer, string feature)
        {
            /// <summary>The report's key.</summary>
            public string Key { get; } = key;

            /// <summary>What declared it, as a problem names it.</summary>
            public string Declarer { get; } = declarer;

            /// <summary>The feature that declared it.</summary>
            public string Feature { get; } = feature;

            /// <summary>The report; null when its placement, contract, parameters or export were refused.</summary>
            public CodedReportDescriptor? Report { get; set; }

            /// <summary>The report action, the stack registry's own descriptor; null for a registration.</summary>
            public ApiActionDescriptor? Action { get; set; }

            /// <summary>The custom export action, the stack registry's own descriptor; null for a platform export or none.</summary>
            public ApiActionDescriptor? Export { get; set; }

            /// <summary>Whether its key was refused: malformed, reserved, another feature's entity's path, or repeated.</summary>
            public bool Refused { get; set; }
        }

        /// <summary>An API action, where the stack registry describes it.</summary>
        /// <param name="Action">The registry's descriptor.</param>
        /// <param name="Method">The method behind it, and the class it is reached through.</param>
        /// <param name="Route">Its route, as the client's API calls name it, such as <c>acme-reports/credit-exposure</c>.</param>
        /// <param name="Feature">The feature that registered its stack or service.</param>
        /// <param name="Companion">Whether it is a stack companion's action.</param>
        /// <param name="Run">Whether it is the reports' run, which answers a report result without declaring a report.</param>
        private sealed record ActionSite(ApiActionDescriptor Action, ActionMethod Method, string Route, string Feature, bool Companion, bool Run);
    }
}

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Crud.Query;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>
    ///     The process-wide collaborators of the report engine: the compiler and its plan cache, the
    ///     documents' validator, the default titles, the query language engine, the stacks and
    ///     query surfaces that name a root's segment and count cap, and the display names a pivot's
    ///     members render. One per process.
    /// </summary>
    /// <param name="compiler">The report compiler.</param>
    /// <param name="plans">The plan cache.</param>
    /// <param name="service">The stack service's collaborators: the validator and the default titles.</param>
    /// <param name="engine">The query language engine, which compiles, binds and reads expressions.</param>
    /// <param name="stacks">The stack registry, which names a root's query segment.</param>
    /// <param name="surfaces">The query surfaces, which hold a root's count cap.</param>
    /// <param name="time">The clock the access decisions are made at.</param>
    /// <param name="displayNames">The renderer of display names, which captions a pivot's navigation members.</param>
    internal sealed class ReportEngineCollaborators(
        ReportCompiler compiler,
        ReportPlanCache plans,
        ReportServiceDependencies service,
        QueryexEngine engine,
        IStackRegistry stacks,
        QuerySurfaces surfaces,
        TimeProvider time,
        IDisplayNames displayNames)
    {
        /// <summary>The report compiler.</summary>
        public ReportCompiler Compiler { get; } = compiler ?? throw new ArgumentNullException(nameof(compiler));

        /// <summary>The plan cache.</summary>
        public ReportPlanCache Plans { get; } = plans ?? throw new ArgumentNullException(nameof(plans));

        /// <summary>The definition documents' validator.</summary>
        public ReportValidator Validator { get; } = (service ?? throw new ArgumentNullException(nameof(service))).Validator;

        /// <summary>The renderer of default titles.</summary>
        public ReportTitles Titles { get; } = service.Titles;

        /// <summary>The query language engine.</summary>
        public QueryexEngine Engine { get; } = engine ?? throw new ArgumentNullException(nameof(engine));

        /// <summary>The stack registry.</summary>
        public IStackRegistry Stacks { get; } = stacks ?? throw new ArgumentNullException(nameof(stacks));

        /// <summary>The query surfaces.</summary>
        public QuerySurfaces Surfaces { get; } = surfaces ?? throw new ArgumentNullException(nameof(surfaces));

        /// <summary>The clock.</summary>
        public TimeProvider Time { get; } = time ?? throw new ArgumentNullException(nameof(time));

        /// <summary>The renderer of display names.</summary>
        public IDisplayNames DisplayNames { get; } = displayNames ?? throw new ArgumentNullException(nameof(displayNames));
    }
}

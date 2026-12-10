// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Crud.Query;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     A stored document that no longer compiles, as the query diagnostics its run answers: an
    ///     invalid expression keeps the engine's code and span, any other problem its own code, and
    ///     each is located at its member's pointer, which the wire carries as its clause.
    /// </summary>
    public sealed class ReportEngineDiagnosticTests
    {
        [Fact]
        public void An_invalid_expression_keeps_the_engines_code_span_and_arguments_at_its_members_pointer()
        {
            QueryexDiagnostic engine = new("QX3001", new QueryexSpan(4, 3), "Select[1]", [new("name", "Amt")]);
            ReportProblem problem = ReportPlan.Invalid(engine, "/summary/columns/1/expr", new QueryexSpan(4, 3));

            QueryexDiagnostic diagnostic = ReportEngine.Diagnostic(problem);

            Assert.Equal(("QX3001", new QueryexSpan(4, 3), "/summary/columns/1/expr"), (diagnostic.Code, diagnostic.Span, diagnostic.Location));
            Assert.Equal([new KeyValuePair<string, string>("name", "Amt")], diagnostic.Arguments);
        }

        [Fact]
        public void Any_other_problem_keeps_its_own_code_and_arguments_as_text_with_no_span()
        {
            var problem = ReportProblem.Of(ReportValidationCodes.UnknownMember, "/list/columns/0/colour", ("limit", 3), ("missing", null));

            QueryexDiagnostic diagnostic = ReportEngine.Diagnostic(problem);

            Assert.Equal((ReportValidationCodes.UnknownMember, new QueryexSpan(0, 0), "/list/columns/0/colour"), (diagnostic.Code, diagnostic.Span, diagnostic.Location));
            Assert.Equal([new KeyValuePair<string, string>("limit", "3")], diagnostic.Arguments);
        }

        [Fact]
        public void On_the_wire_the_pointer_is_the_clause()
        {
            var problem = ReportProblem.Of(ReportValidationCodes.UnknownMember, "/filter");

            QueryDiagnostic wire = QueryWireDiagnostics.ToWire(ReportEngine.Diagnostic(problem));

            Assert.Equal(("/filter", null, ReportValidationCodes.UnknownMember), (wire.Clause, wire.Location, wire.Code));
        }
    }
}

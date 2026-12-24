// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Testing.Support.Performance;

namespace Tellma.Core.Testing.Tests.Performance
{
    /// <summary>
    ///     A performance gate's time budget: a developer's override counts on a developer's machine
    ///     and never on CI, where it would loosen the gate unseen.
    /// </summary>
    public sealed class TimeBudgetTests
    {
        /// <summary>The variable the tests state an override in.</summary>
        private const string Variable = "TELLMA_TEST_BUDGET_MS";

        /// <summary>The gate's own budget.</summary>
        private static readonly TimeSpan Gate = TimeSpan.FromSeconds(2);

        /// <summary>On a developer's machine, the stated budget is in force.</summary>
        [Fact]
        public void A_developers_machine_takes_the_override()
        {
            Assert.Equal(new TimeBudget(TimeSpan.FromSeconds(9), null), Resolve((Variable, "9000")));
        }

        /// <summary>On CI the gate's budget stays in force, and the refused override is named.</summary>
        /// <param name="ci">The variable that says it is CI.</param>
        [Theory]
        [InlineData("CI")]
        [InlineData("GITHUB_ACTIONS")]
        public void CI_refuses_the_override(string ci)
        {
            Assert.Equal(new TimeBudget(Gate, "TELLMA_TEST_BUDGET_MS=9000"), Resolve((Variable, "9000"), (ci, "true")));
        }

        /// <summary>With no override there is nothing to refuse, on CI or off it.</summary>
        [Fact]
        public void The_gates_budget_is_in_force_when_none_is_stated()
        {
            Assert.Equal(new TimeBudget(Gate, null), Resolve());
            Assert.Equal(new TimeBudget(Gate, null), Resolve(("CI", "true")));
        }

        /// <summary>An override that is no positive whole number leaves the gate's budget in force.</summary>
        /// <param name="stated">The override.</param>
        [Theory]
        [InlineData("")]
        [InlineData("0")]
        [InlineData("-1")]
        [InlineData("2.5")]
        [InlineData("fast")]
        public void A_value_that_is_no_positive_number_changes_nothing(string stated)
        {
            Assert.Equal(new TimeBudget(Gate, null), Resolve((Variable, stated)));
        }

        /// <summary>Resolves the budget in an environment that holds the given variables alone.</summary>
        /// <param name="variables">The variables.</param>
        /// <returns>The budget.</returns>
        private static TimeBudget Resolve(params (string Name, string Value)[] variables)
        {
            Dictionary<string, string> environment = variables.ToDictionary(static variable => variable.Name, static variable => variable.Value, StringComparer.Ordinal);
            return TimeBudget.Resolve(Gate, Variable, environment.GetValueOrDefault);
        }
    }
}

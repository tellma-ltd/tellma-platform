// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Queryex.Tests.Syntax
{
    /// <summary>
    ///     The outermost form of a one-item expression, read from its syntax alone: what a host
    ///     chooses a display by, and how it tells a bare path from an expression.
    /// </summary>
    public sealed class OutermostTests
    {
        /// <summary>The engine under test.</summary>
        private readonly QueryexEngine _engine = new();

        [Theory]
        [InlineData("Amount", new[] { "Amount" })]
        [InlineData("Invoice.Customer.Name", new[] { "Invoice", "Customer", "Name" })]
        [InlineData(" ( Invoice.[Order] ) ", new[] { "Invoice", "Order" })]
        [InlineData("today", new[] { "today" })]
        public void A_bare_path_reads_as_its_segments_without_brackets(string text, string[] segments)
        {
            QueryexOutermost? form = _engine.Outermost(text);

            Assert.NotNull(form);
            Assert.Equal(segments, form.Path);
            Assert.Null(form.Function);
            Assert.Empty(form.Arguments);
        }

        [Theory]
        [InlineData("startOfMonth(d)", "startOfMonth", new string?[] { null })]
        [InlineData("month(PostingDate, 'uq')", "month", new string?[] { null, "uq" })]
        [InlineData("((STARTOFYEAR(d, ('et'))))", "STARTOFYEAR", new string?[] { null, "et" })]
        [InlineData("startOfQuarter(d, @Calendar)", "startOfQuarter", new string?[] { null, null })]
        [InlineData("today()", "today", new string?[0])]
        public void A_call_reads_as_its_name_and_its_string_literal_arguments(string text, string function, string?[] arguments)
        {
            QueryexOutermost? form = _engine.Outermost(text);

            Assert.NotNull(form);
            Assert.Null(form.Path);
            Assert.Equal(function, form.Function);
            Assert.Equal(arguments, form.Arguments);
        }

        [Theory]
        [InlineData("Amount + 1")]
        [InlineData("year(d) + 1")]
        [InlineData("'Amount'")]
        [InlineData("@Amount")]
        [InlineData("-Amount")]
        [InlineData("null")]
        public void Any_other_item_reads_as_neither_a_path_nor_a_call(string text)
        {
            QueryexOutermost? form = _engine.Outermost(text);

            Assert.NotNull(form);
            Assert.Null(form.Path);
            Assert.Null(form.Function);
            Assert.Empty(form.Arguments);
        }

        [Theory]
        [InlineData("Amount, Price")]
        [InlineData("Amount desc")]
        [InlineData("Amount +")]
        [InlineData("")]
        public void Text_that_is_not_one_parsed_item_without_a_direction_has_no_form(string text)
        {
            Assert.Null(_engine.Outermost(text));
        }

        [Fact]
        public void A_text_past_the_default_ceilings_has_a_form_under_a_call_sites_wider_ones()
        {
            // One item, a call whose literal argument alone is longer than the default input length.
            string text = "f('" + new string('x', QueryexLimits.Default.MaxInputLength) + "')";
            QueryexLimits wider = QueryexLimits.Default with { MaxInputLength = 2 * QueryexLimits.Default.MaxInputLength };

            Assert.Null(_engine.Outermost(text));
            Assert.Equal("f", _engine.Outermost(text, wider)?.Function);
        }
    }
}

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Testing.Crud;

namespace Tellma.Core.Testing.Tests.Crud
{
    /// <summary>
    ///     The conformance suite's judgement of a background start refused because it needs its caller
    ///     present: accepted only for a sensitive securable that the start's run exercises.
    /// </summary>
    public sealed class BackgroundStartRefusalsTests
    {
        /// <summary>The stack under test.</summary>
        private const string Stack = "x.Order";

        /// <summary>An entity an export of the stack may reach.</summary>
        private const string Other = "x.Customer";

        /// <summary>The export's start.</summary>
        private static readonly ApiActionDescriptor Export = Action("export/start", typeof(ExportRequest));

        /// <summary>The import's start.</summary>
        private static readonly ApiActionDescriptor Import = Action("import/start", typeof(StartImportRequest));

        [Theory]
        [InlineData(Stack, AccessActions.Read, true)]
        [InlineData(Other, AccessActions.Read, true)]
        [InlineData(Stack, AccessActions.Save, false)]
        [InlineData(Stack, AccessActions.Delete, false)]
        public void An_export_may_be_refused_for_a_sensitive_read_of_any_entity_and_for_nothing_else(string resource, string action, bool rightful)
        {
            Assert.Equal(rightful, BackgroundStartRefusals.IsRightful(new Marked((resource, action)), Stack, Export, new ExportRequest(), Refused(resource, action)));
        }

        [Theory]
        [InlineData(ImportMode.Insert, Stack, AccessActions.Save, true)]
        [InlineData(ImportMode.Insert, Stack, AccessActions.Read, false)]
        [InlineData(ImportMode.Update, Stack, AccessActions.Read, true)]
        [InlineData(ImportMode.Upsert, Stack, AccessActions.Read, true)]
        [InlineData(ImportMode.Upsert, Other, AccessActions.Read, false)]
        [InlineData(ImportMode.Upsert, Stack, AccessActions.Delete, false)]
        public void An_import_may_be_refused_for_the_stacks_own_save_and_for_its_read_when_it_updates_rows(ImportMode mode, string resource, string action, bool rightful)
        {
            Assert.Equal(rightful, BackgroundStartRefusals.IsRightful(new Marked((resource, action)), Stack, Import, new StartImportRequest { Mode = mode }, Refused(resource, action)));
        }

        [Fact]
        public void A_refusal_that_names_a_securable_nobody_marked_or_of_another_kind_is_not_excused()
        {
            Marked save = new((Stack, AccessActions.Save));

            // --- Only the save is sensitive, and the export is refused for the read; then another code, and no failure ---
            Assert.False(BackgroundStartRefusals.IsRightful(save, Stack, Export, new ExportRequest(), Refused(Stack, AccessActions.Read)));
            Assert.False(BackgroundStartRefusals.IsRightful(save, Stack, Import, new StartImportRequest(), Refused(Stack, AccessActions.Save, "Other")));
            Assert.False(BackgroundStartRefusals.IsRightful(save, Stack, Import, new StartImportRequest(), failure: null));

            // --- An action that starts nothing is never excused ---
            Assert.False(BackgroundStartRefusals.IsRightful(save, Stack, Action("import", typeof(ImportRequest)), new ImportRequest(), Refused(Stack, AccessActions.Save)));
        }

        /// <summary>An API action of the stack.</summary>
        /// <param name="name">Its name.</param>
        /// <param name="request">Its body's type.</param>
        /// <returns>The descriptor.</returns>
        private static ApiActionDescriptor Action(string name, Type request)
        {
            return new ApiActionDescriptor(name, null, true, true, false, false, false, default, 1, typeof(JobAccepted), new SecurableRef(Stack, AccessActions.Read), request, typeof(object));
        }

        /// <summary>A refusal of one error naming a securable.</summary>
        /// <param name="resource">The resource.</param>
        /// <param name="action">The action.</param>
        /// <param name="code">The error's code.</param>
        /// <returns>The refusal.</returns>
        private static ValidationException Refused(string resource, string action, string code = JobStartCodes.InteractiveRequired)
        {
            return new ValidationException([new ValidationError(ValidationPath.Root, code, new Dictionary<string, object?>(StringComparer.Ordinal) { ["resource"] = resource, ["action"] = action })]);
        }

        /// <summary>A registry of the two resources, in which one pair is sensitive.</summary>
        /// <param name="sensitive">The sensitive pair.</param>
        private sealed class Marked((string Resource, string Action) sensitive) : ISecurableRegistry
        {
            /// <inheritdoc />
            public IReadOnlyList<SecurableDescriptor> All =>
            [
                .. from resource in Resources
                   from action in new[] { AccessActions.Read, AccessActions.Save, AccessActions.Delete }
                   select new SecurableDescriptor(resource, action, null, (resource, action) == sensitive, "x", null),
            ];

            /// <inheritdoc />
            public IReadOnlyList<string> Resources => [Other, Stack];

            /// <inheritdoc />
            public string Fingerprint => "marked";

            /// <inheritdoc />
            public SecurableDescriptor? Find(string resource, string action)
            {
                return All.FirstOrDefault(securable => securable.Resource == resource && securable.Action == action);
            }

            /// <inheritdoc />
            public string? FindResource(string resource)
            {
                return Resources.FirstOrDefault(known => known == resource);
            }

            /// <inheritdoc />
            public IReadOnlyList<SecurableDescriptor> ForResource(string resource)
            {
                return [.. All.Where(securable => securable.Resource == resource)];
            }
        }
    }
}

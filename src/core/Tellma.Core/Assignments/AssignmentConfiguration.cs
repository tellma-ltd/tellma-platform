// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Data.Conventions;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §2.1: the table, its closed-state check, its three user references and its six
    // indexes, each the seek of the statements or reads named beside it.
    /// <summary>
    ///     The model configuration of <c>core.Assignments</c>: the column widths the class does not
    ///     carry, the return flag's default, the check tying the close time to the state, the
    ///     assignee, the assigner and the closer as users, and the indexes the statements and the
    ///     reads seek.
    /// </summary>
    /// <remarks>
    ///     The conventions already give the table its sequence <c>core.sq_Assignments</c>, its
    ///     positive-key check, its <c>datetimeoffset(3)</c> timestamps, the state as non-Unicode text,
    ///     the return flag's default constraint name, and its table type over every column.
    /// </remarks>
    internal sealed class AssignmentConfiguration : IEntityTypeConfiguration<Assignment>
    {
        /// <summary>The index of the open rows by assignee, which the summary's statements name in their hints.</summary>
        internal const string AssigneeOpenIndex = "IX_Assignments_AssigneeOpen";

        /// <summary>The index of the open rows by assigner, which the summary's statements name in their hints.</summary>
        internal const string AssignerOpenIndex = "IX_Assignments_AssignerOpen";

        /// <summary>The open state as the statements and the filters spell it.</summary>
        private static readonly string Open = $"'{nameof(AssignmentState.Open)}'";

        /// <inheritdoc />
        public void Configure(EntityTypeBuilder<Assignment> builder)
        {
            ArgumentNullException.ThrowIfNull(builder);

            // --- Column widths and the return flag's default ---
            _ = builder.Property(static assignment => assignment.Resource).HasMaxLength(Assignment.ResourceLength).IsUnicode(false);
            _ = builder.Property(static assignment => assignment.State).HasMaxLength(Assignment.StateLength);
            _ = builder.Property(static assignment => assignment.Comment).HasMaxLength(Assignment.CommentLength);
            _ = builder.Property(static assignment => assignment.CaptionJson).HasMaxLength(Assignment.CaptionLength);
            _ = builder.Property(static assignment => assignment.IsReturn).HasDefaultValue(false);

            // --- The close time is set exactly when the row is no longer open ---
            _ = builder.ToTable(table => table.HasCheckConstraint(
                "CK_Assignments_Closed",
                $"([State] = {Open} AND [ClosedAt] IS NULL) OR ([State] <> {Open} AND [ClosedAt] IS NOT NULL)"));

            // --- The assignee, the assigner and the closer, whichever leaf the distribution registers ---
            // No cascade: a user is never deleted once past New, and deleting a New user with rows is
            // the pipeline's foreign-key refusal, which is the correct answer.
            IReadOnlyEntityType user = ConventionModel.Leaf(builder.Metadata.Model, typeof(User), "The assignee of core.Assignments");
            _ = builder.HasOne(user.ClrType)
                .WithMany()
                .HasForeignKey(nameof(Assignment.AssigneeId))
                .OnDelete(DeleteBehavior.NoAction);
            _ = builder.HasOne(user.ClrType)
                .WithMany()
                .HasForeignKey(nameof(Assignment.AssignedById))
                .OnDelete(DeleteBehavior.NoAction);
            _ = builder.HasOne(user.ClrType)
                .WithMany()
                .HasForeignKey(nameof(Assignment.ClosedById))
                .OnDelete(DeleteBehavior.NoAction);

            // --- The indexes ---
            // One open row per target: the race two first assigns run, and the close statements' seek.
            _ = builder.HasIndex(static assignment => new { assignment.Resource, assignment.TargetId }, "UX_Assignments_OpenTarget")
                .HasDatabaseName("UX_Assignments_OpenTarget")
                .IsUnique()
                .HasFilter($"[State] = {Open}");

            // The summary's open counts and latest rows assigned to the caller.
            _ = builder.HasIndex(static assignment => new { assignment.AssigneeId, assignment.AssignedAt, assignment.Id }, AssigneeOpenIndex)
                .HasDatabaseName(AssigneeOpenIndex)
                .IsDescending(false, true, true)
                .IncludeProperties(static assignment => assignment.AssignedById)
                .HasFilter($"[State] = {Open}");

            // The summary's open rows the caller assigned to others.
            _ = builder.HasIndex(static assignment => new { assignment.AssignedById, assignment.AssignedAt, assignment.Id }, AssignerOpenIndex)
                .HasDatabaseName(AssignerOpenIndex)
                .IsDescending(false, true, true)
                .IncludeProperties(static assignment => assignment.AssigneeId)
                .HasFilter($"[State] = {Open} AND [AssignedById] IS NOT NULL");

            // The Assignments page's "to me" and "All" tabs.
            _ = builder.HasIndex(static assignment => new { assignment.AssigneeId, assignment.AssignedAt, assignment.Id }, "IX_Assignments_Assignee")
                .HasDatabaseName("IX_Assignments_Assignee")
                .IsDescending(false, true, true)
                .IncludeProperties(static assignment => new { assignment.State, assignment.AssignedById });

            // The Assignments page's "by me" tab.
            _ = builder.HasIndex(static assignment => new { assignment.AssignedById, assignment.AssignedAt, assignment.Id }, "IX_Assignments_Assigner")
                .HasDatabaseName("IX_Assignments_Assigner")
                .IsDescending(false, true, true)
                .IncludeProperties(static assignment => new { assignment.State, assignment.AssigneeId })
                .HasFilter("[AssignedById] IS NOT NULL");

            // A target's trail, and the delete of a deleted target's rows in every state.
            _ = builder.HasIndex(static assignment => new { assignment.Resource, assignment.TargetId, assignment.AssignedAt, assignment.Id }, "IX_Assignments_Target")
                .HasDatabaseName("IX_Assignments_Target")
                .IsDescending(false, false, true, true);
        }
    }
}

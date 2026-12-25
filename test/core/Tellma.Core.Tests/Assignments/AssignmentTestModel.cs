// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Composition;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Assignments
{
    /// <summary>
    ///     The assignment tests' model: an <c>asg</c> feature with an assignable task, an assignable
    ///     ticket keyed by a long, and a note that is not assignable, each a stack serving every
    ///     operation.
    /// </summary>
    internal static class AssignmentTestModel
    {
        /// <summary>The feature's name.</summary>
        public const string FeatureName = "asg";

        /// <summary>The assignable task's resource.</summary>
        public const string TaskResource = "asg.AsTask";

        /// <summary>The assignable ticket's resource.</summary>
        public const string TicketResource = "asg.AsTicket";

        /// <summary>The plain note's resource.</summary>
        public const string NoteResource = "asg.AsNote";

        /// <summary>Composes the model.</summary>
        /// <param name="tellma">The builder.</param>
        public static void Compose(TellmaBuilder tellma)
        {
            Compose(tellma, static _ => { });
        }

        /// <summary>Composes the model with more of the feature's contribution.</summary>
        /// <param name="tellma">The builder.</param>
        /// <param name="more">Adds to the feature's contribution.</param>
        public static void Compose(TellmaBuilder tellma, Action<FeatureContribution> more)
        {
            ArgumentNullException.ThrowIfNull(tellma);
            ArgumentNullException.ThrowIfNull(more);
            _ = tellma.AddFeature(new TestFeature<Tag.C>(FeatureName, contribute: contribution =>
            {
                _ = contribution.Entity<AsTask>().Entity<AsTicket>().Entity<AsNote>();
                more(contribution);
            }));
        }
    }

    /// <summary>An assignable task.</summary>
    [Table("AsTasks", Schema = "asg")]
    [TableType]
    [Assignable]
    [Stack(Operations = StackOperations.All)]
    public class AsTask : TopLevelEntity
    {
        /// <summary>The title.</summary>
        [MaxLength(255)]
        public string Title { get; set; } = null!;
    }

    /// <summary>An assignable ticket, keyed by a long.</summary>
    [Table("AsTickets", Schema = "asg")]
    [TableType]
    [Assignable]
    [Stack(Operations = StackOperations.All)]
    public class AsTicket : TopLevelEntity<long>
    {
        /// <summary>The subject.</summary>
        [MaxLength(255)]
        public string Subject { get; set; } = null!;
    }

    /// <summary>A note that is not assignable.</summary>
    [Table("AsNotes", Schema = "asg")]
    [TableType]
    [Stack(Operations = StackOperations.All)]
    public class AsNote : TopLevelEntity
    {
        /// <summary>The text.</summary>
        [MaxLength(255)]
        public string Text { get; set; } = null!;
    }

    /// <summary>An assignable memo whose stack serves queries only.</summary>
    [Table("AsMemos", Schema = "asg")]
    [TableType]
    [Assignable]
    [Stack(Operations = StackOperations.Query)]
    public class AsMemo : TopLevelEntity
    {
        /// <summary>The text.</summary>
        [MaxLength(255)]
        public string Text { get; set; } = null!;
    }

    /// <summary>An assignable draft the model knows but no feature contributes as a stack.</summary>
    [Table("AsDrafts", Schema = "asg")]
    [TableType]
    [Assignable]
    public class AsDraft : TopLevelEntity
    {
        /// <summary>The text.</summary>
        [MaxLength(255)]
        public string Text { get; set; } = null!;
    }

    /// <summary>The draft's model configuration, which adds it to the model without a stack.</summary>
    internal sealed class AsDraftModel : IEntityTypeConfiguration<AsDraft>
    {
        /// <inheritdoc />
        public void Configure(EntityTypeBuilder<AsDraft> builder)
        {
            ArgumentNullException.ThrowIfNull(builder);
        }
    }
}

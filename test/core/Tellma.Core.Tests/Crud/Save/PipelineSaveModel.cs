// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Composition;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Crud.Save
{
    // The save pipeline suite's model: an activatable document whose columns carry every ownership
    // the pipeline judges (server-owned, write-once, derived, defaulted, multilingual twins, a value
    // set, a display-name prefix, whitespace kept or trimmed), a unique code and a unique write-once
    // serial, references to a guarded category whose read is sensitive, one of them declaring an open
    // lookup in vain, two to a tag no securable guards, one of them declaring an open lookup and the
    // other not, one to another document, to a line (a child with a query surface) and to a sub-line
    // (a child without one), a vault no securable guards and no reference opens, lines with a code unique within their document and a barcode unique across
    // documents, sub-lines below them, a warning a validator may raise, and a tree. Two persist
    // effects and the service's persist hooks report to one shared body a test sets; a details
    // contributor serves an extra whose assembly fails, and the access guards record their calls.

    /// <summary>Composes the save pipeline suite's model.</summary>
    internal static class PipelineSaveModel
    {
        /// <summary>The documents' resource.</summary>
        public const string Documents = "ps.PsDocument";

        /// <summary>The categories' resource.</summary>
        public const string Categories = "ps.PsCategory";

        /// <summary>The tags' entity, which no securable guards.</summary>
        public const string Tags = "ps.PsTag";

        /// <summary>The vaults' entity, which no securable guards and a line's reference alone declares open.</summary>
        public const string Vaults = "ps.PsVault";

        /// <summary>The bins' entity, which a save guards and no read does.</summary>
        public const string Bins = "ps.PsBin";

        /// <summary>The lines' entity, a child query surface of the documents.</summary>
        public const string Lines = "ps.PsLine";

        /// <summary>The sub-lines' entity, a child with no query surface.</summary>
        public const string SubLines = "ps.PsSubLine";

        /// <summary>The nodes' resource.</summary>
        public const string Nodes = "ps.PsNode";

        /// <summary>The colours' value set.</summary>
        public const string Colors = "ps.Color";

        /// <summary>The warning the documents' validator may raise.</summary>
        public const string Recost = "Ps.Recost";

        /// <summary>Adds the model's feature.</summary>
        /// <param name="tellma">The composition's builder.</param>
        public static void Compose(TellmaBuilder tellma)
        {
            _ = tellma.AddFeature(new TestFeature<Tag.A>("pipeline-save", contribute: static contribution => contribution
                .Entity<PsDocument, PsDocumentService>()
                .Entity<PsCategory>()
                .Entity<PsTag>()
                .Entity<PsVault>()
                .Entity<PsBin>()
                .Entity<PsNode>()
                .Validator<PsDocument, PsDocumentValidator>()
                .PersistEffect<PsDocument, PsFirstEffect>()
                .PersistEffect<PsDocument, PsSecondEffect>()
                .DetailsContributor<PsDocument, PsDetails>()
                .Model<PsLineConfiguration>()
                .Confirmation(Recost)
                .ValueSet(new ValueSetDescriptor(Colors, [new ValueSetEntry("Red", null, "Red"), new ValueSetEntry("Blue", null, "Blue")]))
                .Securables(static securables => securables.MarkSensitive(Categories, AccessActions.Read))));
        }
    }

    /// <summary>The model's document, activatable.</summary>
    [Table("Documents", Schema = "ps")]
    [TableType]
    [DisplayNameSource(nameof(Name), Prefix = nameof(Prefix))]
    public class PsDocument : TopLevelEntity, IActivatable
    {
        /// <summary>The code, unique on its own.</summary>
        [MaxLength(10)]
        [Unique]
        public string? Code { get; set; }

        /// <summary>The name in the primary language.</summary>
        [MaxLength(50)]
        [Multilingual]
        public string Name { get; set; } = null!;

        /// <summary>The name in the secondary language.</summary>
        public string? Name2 { get; set; }

        /// <summary>The name in the tertiary language.</summary>
        public string? Name3 { get; set; }

        /// <summary>The display-name prefix.</summary>
        [MaxLength(10)]
        public string? Prefix { get; set; }

        /// <summary>A note, trimmed.</summary>
        [MaxLength(50)]
        public string? Memo { get; set; }

        /// <summary>A note whose whitespace is kept.</summary>
        [MaxLength(50)]
        [PreserveWhitespace]
        public string? Raw { get; set; }

        /// <summary>A colour from the model's set.</summary>
        [MaxLength(10)]
        [ValueSet(PipelineSaveModel.Colors)]
        public string? Color { get; set; }

        /// <summary>A handler, set once on insert.</summary>
        [MaxLength(10)]
        [WriteOnce]
        public string? Handler { get; set; }

        /// <summary>Where the document came from, set once on insert; its column admits no null, and a new document starts as a manual one.</summary>
        [MaxLength(10)]
        [WriteOnce]
        public string Source { get; set; } = "manual";

        /// <summary>A serial, set once on insert and unique on its own.</summary>
        [MaxLength(10)]
        [WriteOnce]
        [Unique]
        public string? Serial { get; set; }

        /// <summary>A title the service fills when the client sends none.</summary>
        [MaxLength(50)]
        [Defaulted]
        public string Title { get; set; } = null!;

        /// <summary>A total the service computes.</summary>
        [Derived]
        [Column(TypeName = "decimal(19,4)")]
        public decimal? Total { get; set; }

        /// <summary>A column the server writes.</summary>
        [MaxLength(10)]
        [ServerOwned]
        public string? Audit { get; set; }

        /// <summary>The category.</summary>
        [References(typeof(PsCategory))]
        public int? CategoryId { get; set; }

        /// <summary>The fallback category, whose open lookup a guarded target ignores.</summary>
        [References(typeof(PsCategory))]
        [OpenLookup]
        public int? FallbackCategoryId { get; set; }

        /// <summary>The tag, an entity no securable guards, whose rows this property alone may name.</summary>
        [References(typeof(PsTag))]
        [OpenLookup]
        public int? TagId { get; set; }

        /// <summary>A second tag, which declares nothing, so it can name none.</summary>
        [References(typeof(PsTag))]
        public int? SealedTagId { get; set; }

        /// <summary>The vault, an entity no securable guards and nothing declares open.</summary>
        [References(typeof(PsVault))]
        public int? VaultId { get; set; }

        /// <summary>Another document.</summary>
        [References(typeof(PsDocument))]
        public int? RelatedId { get; set; }

        /// <summary>A line of a document, a child with a query surface of its own.</summary>
        [References(typeof(PsLine))]
        public int? LineRefId { get; set; }

        /// <summary>A sub-line of a document, a child with no query surface.</summary>
        [References(typeof(PsSubLine))]
        public int? SubLineRefId { get; set; }

        /// <summary>Whether the document is active; left without an initialiser, so only the pipeline makes a new one active.</summary>
        public bool IsActive { get; set; }

        /// <summary>The lines.</summary>
        [NotMapped]
        [MaxChildren(5)]
        public List<PsLine>? Lines { get; set; }
    }

    /// <summary>A document's line.</summary>
    [Table("Lines", Schema = "ps")]
    [TableType]
    public class PsLine : ChildEntity
    {
        /// <summary>The document.</summary>
        [ParentKey]
        public int DocumentId { get; set; }

        /// <summary>A code unique within the document.</summary>
        [MaxLength(10)]
        [Unique]
        public string? LineCode { get; set; }

        /// <summary>A barcode unique across every document, through the configuration's index.</summary>
        [MaxLength(10)]
        public string? Barcode { get; set; }

        /// <summary>The line's category.</summary>
        [References(typeof(PsCategory))]
        public int? CategoryId { get; set; }

        /// <summary>The line's vault, which this property alone declares open.</summary>
        [References(typeof(PsVault))]
        [OpenLookup]
        public int? VaultId { get; set; }

        /// <summary>The sub-lines, at most four per line.</summary>
        [NotMapped]
        [MaxChildren(4)]
        public List<PsSubLine>? SubLines { get; set; }
    }

    /// <summary>The lines' configuration: an index that makes the barcode unique across every document.</summary>
    public sealed class PsLineConfiguration : IEntityTypeConfiguration<PsLine>
    {
        /// <inheritdoc />
        public void Configure(EntityTypeBuilder<PsLine> builder)
        {
            _ = builder.HasIndex(static line => line.Barcode).IsUnique().HasDatabaseName("UX_Lines_Barcode");
        }
    }

    /// <summary>A line's sub-line, with no query surface, so no securable of its own.</summary>
    [Table("SubLines", Schema = "ps")]
    [TableType]
    [ApiResource(Queryable = false)]
    public class PsSubLine : ChildEntity
    {
        /// <summary>The line.</summary>
        [ParentKey]
        public int LineId { get; set; }

        /// <summary>A note.</summary>
        [MaxLength(10)]
        public string? Note { get; set; }
    }

    /// <summary>A category, guarded by its stack's securables, its read sensitive.</summary>
    [Table("Categories", Schema = "ps")]
    [TableType]
    public class PsCategory : TopLevelEntity
    {
        /// <summary>The name.</summary>
        [MaxLength(50)]
        public string Name { get; set; } = null!;
    }

    /// <summary>A tag, whose stack declares no operation, so no securable guards it.</summary>
    [Table("Tags", Schema = "ps")]
    [TableType]
    [Stack(Operations = StackOperations.None)]
    public class PsTag : TopLevelEntity
    {
        /// <summary>The name.</summary>
        [MaxLength(50)]
        public string Name { get; set; } = null!;
    }

    /// <summary>A bin, whose stack serves saves alone, so its securables have no read.</summary>
    [Table("Bins", Schema = "ps")]
    [TableType]
    [Stack(Operations = StackOperations.Save)]
    public class PsBin : TopLevelEntity
    {
        /// <summary>The name.</summary>
        [MaxLength(50)]
        public string Name { get; set; } = null!;
    }

    /// <summary>A vault, whose stack declares no operation, so no securable guards it.</summary>
    [Table("Vaults", Schema = "ps")]
    [TableType]
    [Stack(Operations = StackOperations.None)]
    public class PsVault : TopLevelEntity
    {
        /// <summary>The name.</summary>
        [MaxLength(50)]
        public string Name { get; set; } = null!;
    }

    /// <summary>The model's tree.</summary>
    [Table("Nodes", Schema = "ps")]
    [TableType]
    public class PsNode : TreeEntity
    {
        /// <summary>The code.</summary>
        [MaxLength(10)]
        public string Code { get; set; } = null!;
    }

    /// <summary>The documents' service, whose hooks a test sets.</summary>
    /// <param name="factory">The pipeline factory.</param>
    /// <param name="persistence">The persist hooks' body, which a test sets; null in a rig that sets none.</param>
    public sealed class PsDocumentService(IEntityPipelineFactory factory, PsPersistence? persistence = null) : EntityService<PsDocument>(factory)
    {
        /// <summary>The preprocessing hook; nothing when null.</summary>
        public Func<SaveContext<PsDocument>, Task>? Preprocess { get; set; }

        /// <summary>The validation hook; nothing when null.</summary>
        public Func<SaveContext<PsDocument>, Task>? Validate { get; set; }

        /// <inheritdoc />
        protected override Task PreprocessAsync(SaveContext<PsDocument> context)
        {
            return Preprocess?.Invoke(context) ?? Task.CompletedTask;
        }

        /// <inheritdoc />
        protected override Task ValidateAsync(SaveContext<PsDocument> context)
        {
            return Validate?.Invoke(context) ?? Task.CompletedTask;
        }

        /// <inheritdoc />
        protected override Task ContributeAsync(PersistContext<PsDocument> context)
        {
            return persistence?.Contribute?.Invoke(PsPersistence.Service, context) ?? Task.CompletedTask;
        }

        /// <inheritdoc />
        protected override Task AfterCommitAsync(PersistOutcome<PsDocument> outcome)
        {
            return persistence?.AfterCommit?.Invoke(PsPersistence.Service, outcome) ?? Task.CompletedTask;
        }
    }

    /// <summary>What the documents' persist participants do, which a test sets: shared by the rig's scopes.</summary>
    public sealed class PsPersistence
    {
        /// <summary>The name the service's hooks report under.</summary>
        public const string Service = "service";

        /// <summary>The name the first effect reports under.</summary>
        public const string First = "first";

        /// <summary>The name the second effect reports under.</summary>
        public const string Second = "second";

        /// <summary>Each participant's contribution, given the participant's name; nothing when null.</summary>
        public Func<string, PersistContext<PsDocument>, Task>? Contribute { get; set; }

        /// <summary>Each participant's post-commit step, given the participant's name; nothing when null.</summary>
        public Func<string, PersistOutcome<PsDocument>, Task>? AfterCommit { get; set; }
    }

    /// <summary>The documents' first persist effect, reporting to the shared body.</summary>
    /// <param name="persistence">The body; null in a rig that sets none.</param>
    public sealed class PsFirstEffect(PsPersistence? persistence = null) : IPersistEffect<PsDocument>
    {
        /// <inheritdoc />
        public Task ContributeAsync(PersistContext<PsDocument> context)
        {
            return persistence?.Contribute?.Invoke(PsPersistence.First, context) ?? Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task AfterCommitAsync(PersistOutcome<PsDocument> outcome)
        {
            return persistence?.AfterCommit?.Invoke(PsPersistence.First, outcome) ?? Task.CompletedTask;
        }
    }

    /// <summary>The documents' second persist effect, reporting to the shared body.</summary>
    /// <param name="persistence">The body; null in a rig that sets none.</param>
    public sealed class PsSecondEffect(PsPersistence? persistence = null) : IPersistEffect<PsDocument>
    {
        /// <inheritdoc />
        public Task ContributeAsync(PersistContext<PsDocument> context)
        {
            return persistence?.Contribute?.Invoke(PsPersistence.Second, context) ?? Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task AfterCommitAsync(PersistOutcome<PsDocument> outcome)
        {
            return persistence?.AfterCommit?.Invoke(PsPersistence.Second, outcome) ?? Task.CompletedTask;
        }
    }

    /// <summary>The documents' details contributor: an extra whose assembly after the batch fails.</summary>
    [DetailsExtras(Failing)]
    public sealed class PsDetails : IDetailsContributor<PsDocument>
    {
        /// <summary>The extra whose assembly throws.</summary>
        public const string Failing = "failing";

        /// <inheritdoc />
        public void Contribute(DetailsPlan<PsDocument> plan, IReadOnlySet<string> requested)
        {
            ArgumentNullException.ThrowIfNull(plan);
            plan.AddComputedExtra<int>(Failing, static _ => throw new InvalidOperationException("The extra's assembly failed."));
        }
    }

    /// <summary>
    ///     The access guards, recording each call and appending a statement named after it, so a test
    ///     reads where in the persist batch each landed.
    /// </summary>
    public sealed class PsGuards : IAccessGuards
    {
        /// <summary>The text of the lock's statement.</summary>
        public const string Lock = "lock";

        /// <summary>The text of the invariants' statement.</summary>
        public const string Invariants = "invariants";

        /// <summary>The calls, in order.</summary>
        public List<string> Calls { get; } = [];

        /// <inheritdoc />
        public void ContributeLock(IDataBatch batch)
        {
            ArgumentNullException.ThrowIfNull(batch);
            Calls.Add(Lock);
            _ = batch.Sql($"SELECT {Lock};", SqlOptions.None);
        }

        /// <inheritdoc />
        public void ContributeInvariants(IDataBatch batch)
        {
            ArgumentNullException.ThrowIfNull(batch);
            Calls.Add(Invariants);
            _ = batch.Sql($"SELECT {Invariants};", SqlOptions.None);
        }
    }

    /// <summary>What the documents' validator does, which a test sets: shared by the rig's scopes.</summary>
    internal sealed class PsValidation
    {
        /// <summary>The validator's body; nothing when null.</summary>
        public Func<SaveContext<PsDocument>, Task>? Validate { get; set; }
    }

    /// <summary>The documents' validator, whose body a test sets through <see cref="PsValidation" />.</summary>
    /// <param name="validation">The body.</param>
    internal sealed class PsDocumentValidator(PsValidation validation) : IEntityValidator<PsDocument>
    {
        /// <inheritdoc />
        public Task ValidateAsync(SaveContext<PsDocument> context)
        {
            return validation.Validate?.Invoke(context) ?? Task.CompletedTask;
        }
    }
}

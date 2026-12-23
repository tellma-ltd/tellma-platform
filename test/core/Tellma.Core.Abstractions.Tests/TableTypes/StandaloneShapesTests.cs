// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Reflection;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Hosting;
using Tellma.Core.Abstractions.TableTypes;

namespace Tellma.Core.Abstractions.Tests.TableTypes
{
    /// <summary>The standalone table-type shapes: plain classes the platform maps in schema dbo under their class names.</summary>
    public class StandaloneShapesTests
    {
        [Theory]
        [InlineData(typeof(IdList), typeof(int))]
        [InlineData(typeof(BigIdList), typeof(long))]
        [InlineData(typeof(GuidList), typeof(Guid))]
        [InlineData(typeof(StringList), typeof(string))]
        [InlineData(typeof(DateList), typeof(DateOnly))]
        public void Each_key_list_is_a_table_type_class_with_one_key(Type list, Type key)
        {
            TableTypeAttribute attribute = list.GetCustomAttribute<TableTypeAttribute>()!;
            PropertyInfo id = Assert.Single(list.GetProperties());

            Assert.Equal((null, null), (attribute.Name, attribute.Schema));
            Assert.Equal(("Id", key), (id.Name, id.PropertyType));
            Assert.NotNull(id.GetCustomAttribute<KeyAttribute>());
        }

        [Theory]
        [InlineData(typeof(IdStampList), typeof(int))]
        [InlineData(typeof(BigIdStampList), typeof(long))]
        public void Each_stamp_list_carries_an_id_and_a_seven_digit_stamp(Type list, Type key)
        {
            PropertyInfo[] properties = list.GetProperties();

            Assert.Equal([("Id", key), ("ModifiedAt", typeof(DateTimeOffset))], properties.Select(static property => (property.Name, property.PropertyType)));
            Assert.NotNull(properties[0].GetCustomAttribute<KeyAttribute>());
            Assert.Equal("datetimeoffset(7)", properties[1].GetCustomAttribute<ColumnAttribute>()!.TypeName);
            Assert.NotNull(list.GetCustomAttribute<TableTypeAttribute>());
        }

        [Fact]
        public void The_version_tag_list_is_a_table_type_class()
        {
            Assert.NotNull(typeof(VersionTagList).GetCustomAttribute<TableTypeAttribute>());
        }

        [Theory]
        [InlineData(typeof(NotificationRequestList), new[] { "RequestOrdinal" }, new[] { "RequestOrdinal", "Severity", "ArgumentsJson", "TargetResource", "TargetId", "ActorUserId", "DedupKey" })]
        [InlineData(typeof(NotificationRowList), new[] { "Ordinal" }, new[] { "Ordinal", "RequestOrdinal", "UserId" })]
        [InlineData(typeof(NotificationSliceList), new[] { "SliceOrdinal" }, new[] { "SliceOrdinal", "FirstOrdinal", "LastOrdinal", "ArgumentsJson" })]
        [InlineData(typeof(NotificationPreferenceList), new[] { "Type", "Channel" }, new[] { "Type", "Channel", "Enabled" })]
        public void Each_notification_list_is_a_table_type_class_with_its_columns_and_key(Type list, string[] key, string[] columns)
        {
            PropertyInfo[] properties = list.GetProperties();

            Assert.NotNull(list.GetCustomAttribute<TableTypeAttribute>());
            Assert.Equal(columns, properties.Select(static property => property.Name));
            Assert.Equal(key, properties.Where(static property => property.GetCustomAttribute<KeyAttribute>() is not null).Select(static property => property.Name));
        }

        [Fact]
        public void The_notification_lists_size_their_text_columns_as_the_tables_do()
        {
            Assert.Equal(64, typeof(NotificationPreferenceList).GetProperty(nameof(NotificationPreferenceList.Type))!.GetCustomAttribute<MaxLengthAttribute>()!.Length);
            Assert.Equal("varchar(16)", typeof(NotificationPreferenceList).GetProperty(nameof(NotificationPreferenceList.Channel))!.GetCustomAttribute<ColumnAttribute>()!.TypeName);

            // A request's values are typed as the notification table's columns.
            Assert.Equal("varchar(8)", typeof(NotificationRequestList).GetProperty(nameof(NotificationRequestList.Severity))!.GetCustomAttribute<ColumnAttribute>()!.TypeName);
            Assert.Equal(4000, typeof(NotificationRequestList).GetProperty(nameof(NotificationRequestList.ArgumentsJson))!.GetCustomAttribute<MaxLengthAttribute>()!.Length);
            Assert.Equal("varchar(128)", typeof(NotificationRequestList).GetProperty(nameof(NotificationRequestList.TargetResource))!.GetCustomAttribute<ColumnAttribute>()!.TypeName);
            Assert.Equal(128, typeof(NotificationRequestList).GetProperty(nameof(NotificationRequestList.DedupKey))!.GetCustomAttribute<MaxLengthAttribute>()!.Length);

            // The slice's arguments are unbounded: an unannotated string maps to nvarchar(max).
            PropertyInfo arguments = typeof(NotificationSliceList).GetProperty(nameof(NotificationSliceList.ArgumentsJson))!;
            Assert.Null(arguments.GetCustomAttribute<MaxLengthAttribute>());
            Assert.Null(arguments.GetCustomAttribute<ColumnAttribute>());
        }

        [Theory]
        [InlineData(typeof(JobRequestList), new[] { "Ordinal" }, new[] { "Ordinal", "HandlerKey", "LabelKey", "LabelArgumentsJson", "DueAt", "ArgumentsJson", "TraceParent", "ConfirmedKeys", "RunAsUserId", "RequestedById", "OwnerId" })]
        [InlineData(typeof(JobOutcomeList), new[] { "Id" }, new[] { "Id", "Status", "Released", "Interrupted", "RetryAfterSeconds", "ErrorCode", "ErrorArgumentsJson", "ErrorTraceId", "StateJson", "PendingConfirmationsJson" })]
        [InlineData(typeof(JobProgressList), new[] { "Id" }, new[] { "Id", "ProgressPercent", "ProgressKey", "ProgressArgumentsJson", "StateJson" })]
        [InlineData(typeof(JobLeaseList), new[] { "Id" }, new[] { "Id", "LeaseSeconds" })]
        [InlineData(typeof(ScheduleNextList), new[] { "ScheduleId" }, new[] { "ScheduleId", "NextDueAt", "LastScheduledFor" })]
        public void Each_job_list_is_a_table_type_class_with_its_columns_and_key(Type list, string[] key, string[] columns)
        {
            PropertyInfo[] properties = list.GetProperties();

            Assert.NotNull(list.GetCustomAttribute<TableTypeAttribute>());
            Assert.Equal(columns, properties.Select(static property => property.Name));
            Assert.Equal(key, properties.Where(static property => property.GetCustomAttribute<KeyAttribute>() is not null).Select(static property => property.Name));
        }

        [Theory]
        [InlineData(typeof(JobRequestList), nameof(JobRequestList.HandlerKey), 64, null)]
        [InlineData(typeof(JobRequestList), nameof(JobRequestList.LabelKey), 64, null)]
        [InlineData(typeof(JobRequestList), nameof(JobRequestList.LabelArgumentsJson), 4000, null)]
        [InlineData(typeof(JobRequestList), nameof(JobRequestList.TraceParent), 55, null)]
        [InlineData(typeof(JobRequestList), nameof(JobRequestList.ConfirmedKeys), null, "varchar(2000)")]
        [InlineData(typeof(JobRequestList), nameof(JobRequestList.ArgumentsJson), null, null)]
        [InlineData(typeof(JobOutcomeList), nameof(JobOutcomeList.ErrorCode), 64, null)]
        [InlineData(typeof(JobOutcomeList), nameof(JobOutcomeList.ErrorArgumentsJson), 4000, null)]
        [InlineData(typeof(JobOutcomeList), nameof(JobOutcomeList.ErrorTraceId), null, "varchar(32)")]
        [InlineData(typeof(JobOutcomeList), nameof(JobOutcomeList.StateJson), null, null)]
        [InlineData(typeof(JobOutcomeList), nameof(JobOutcomeList.PendingConfirmationsJson), null, null)]
        [InlineData(typeof(JobProgressList), nameof(JobProgressList.ProgressKey), 64, null)]
        [InlineData(typeof(JobProgressList), nameof(JobProgressList.ProgressArgumentsJson), 4000, null)]
        [InlineData(typeof(JobProgressList), nameof(JobProgressList.StateJson), null, null)]
        public void The_job_lists_size_their_text_columns_as_the_job_table_does(Type list, string column, int? maxLength, string? storeType)
        {
            // An unannotated string maps to nvarchar(max).
            PropertyInfo property = list.GetProperty(column)!;

            Assert.Equal(maxLength, property.GetCustomAttribute<MaxLengthAttribute>()?.Length);
            Assert.Equal(storeType, property.GetCustomAttribute<ColumnAttribute>()?.TypeName);
        }

        [Fact]
        public void The_application_role_is_a_platform_constant()
        {
            Assert.Equal("tellma_app", DatabaseRoles.Application);
        }
    }
}

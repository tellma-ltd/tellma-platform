// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Time.Testing;

namespace Tellma.Core.Tests.Infrastructure
{
    /// <summary>
    ///     A fake clock whose wall clock can be stepped, forward or back, without moving the monotonic
    ///     clock or the timers, as an operator or a time service steps a machine's. The fake it extends
    ///     moves both together.
    /// </summary>
    /// <param name="start">The first wall-clock time.</param>
    internal sealed class SteppingTimeProvider(DateTimeOffset start) : FakeTimeProvider(start)
    {
        /// <summary>How far the wall clock was stepped, in ticks.</summary>
        private long _step;

        /// <inheritdoc />
        public override DateTimeOffset GetUtcNow()
        {
            return base.GetUtcNow().AddTicks(Interlocked.Read(ref _step));
        }

        // The base reads its timestamp from GetUtcNow, which would step it too; its own time never does.
        /// <inheritdoc />
        public override long GetTimestamp()
        {
            return base.GetUtcNow().UtcTicks;
        }

        /// <inheritdoc />
        public override long TimestampFrequency => TimeSpan.TicksPerSecond;

        /// <summary>Steps the wall clock alone.</summary>
        /// <param name="by">How far; negative to set it back.</param>
        public void StepWallClock(TimeSpan by)
        {
            _ = Interlocked.Add(ref _step, by.Ticks);
        }
    }
}

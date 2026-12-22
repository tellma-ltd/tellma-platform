// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Timeouts;

namespace Tellma.Core.AspNetCore.Limits
{
    // Spec 0016 §8.2 lets a report and a blob wait their turn in a queue, and §8.3's timeout bounds a
    // request's own work. The permits are taken past the tenant, inside the timeout, so a wait stops
    // the clock: an image that waited behind a page of others still has its whole time to be read, and
    // the queue's own length bounds the wait. The framework's timer cannot be started again once
    // stopped, so this clock starts one of its own.

    /// <summary>
    ///     A request's timeout, which a wait for a permit stops and which starts afresh, whole, when
    ///     the wait ends. It stands in for the framework's timeout feature, so whoever turns the
    ///     timeout off, or reads whether it fired, does so whichever timer runs.
    /// </summary>
    internal sealed class RequestClock : IHttpRequestTimeoutFeature, IDisposable
    {
        private readonly HttpContext _context;
        private readonly TimeSpan _timeout;
        private readonly CancellationToken _aborted;
        private CancellationTokenSource? _timer;
        private CancellationTokenSource? _linked;

        /// <summary>Creates the clock over the framework's running timer, and puts itself in its place.</summary>
        /// <param name="context">The request.</param>
        /// <param name="inner">The framework's feature.</param>
        /// <param name="timeout">The endpoint's timeout, which a restart begins again.</param>
        public RequestClock(HttpContext context, IHttpRequestTimeoutFeature inner, TimeSpan timeout)
        {
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(inner);
            (_context, Framework, _timeout, _aborted) = (context, inner, timeout, context.RequestAborted);
            context.Features.Set<IHttpRequestTimeoutFeature>(this);
        }

        /// <summary>The framework's own feature, whose timer runs until a wait stops it.</summary>
        internal IHttpRequestTimeoutFeature Framework { get; }

        /// <inheritdoc />
        public CancellationToken RequestTimeoutToken => _timer?.Token ?? Framework.RequestTimeoutToken;

        /// <summary>Whether the timer a restart began fired. The framework answers for its own.</summary>
        public bool RestartedTimedOut => _timer is { IsCancellationRequested: true } && !_aborted.IsCancellationRequested;

        /// <inheritdoc />
        public void DisableTimeout()
        {
            Framework.DisableTimeout();
            _timer?.CancelAfter(Timeout.InfiniteTimeSpan);
        }

        /// <summary>
        ///     Starts the timeout again, whole, after <see cref="DisableTimeout" /> stopped it: the
        ///     request's aborted token becomes one the new timer cancels as well.
        /// </summary>
        public void Restart()
        {
            // --- One wait per request, so at most one restart; a second only pushes the same timer back ---
            if (_timer is not null)
            {
                _timer.CancelAfter(_timeout);
                return;
            }

            _timer = new CancellationTokenSource(_timeout);
            _linked = CancellationTokenSource.CreateLinkedTokenSource(_aborted, _timer.Token);
            _context.RequestAborted = _linked.Token;
        }

        /// <summary>Puts the framework's feature and token back, and drops the timer.</summary>
        public void Dispose()
        {
            _context.Features.Set(Framework);
            _context.RequestAborted = _aborted;
            _linked?.Dispose();
            _timer?.Dispose();
        }
    }
}

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Notifications
{
    // Spec 0015 §13.3: a channel's sender is a participant of the delivery job's frame and of no other.
    // The delivery handler names the senders it is about to run, since the frame, opened by the job
    // worker for the handler's class, does not know them.
    /// <summary>
    ///     The frame of the notification delivery job, as its handler sees it: the one frame that
    ///     admits the channels' senders as participants, so the rows they enlist commit with the
    ///     delivery's completion.
    /// </summary>
    internal interface INotificationDeliveryFrame
    {
        /// <summary>Admits the channels' senders the delivery runs, before any of them enlists.</summary>
        /// <param name="senders">The senders' classes.</param>
        /// <exception cref="ArgumentNullException"><paramref name="senders" /> is null.</exception>
        /// <exception cref="InvalidOperationException">The frame was not opened for the delivery handler, or it persisted already.</exception>
        void AdmitSenders(IEnumerable<Type> senders);
    }
}

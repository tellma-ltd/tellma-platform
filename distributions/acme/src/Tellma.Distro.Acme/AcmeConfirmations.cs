// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Distro.Acme
{
    /// <summary>
    ///     The warnings Acme's stacks ask the caller to confirm before a write commits. Each is a
    ///     dotted PascalCase resource key, declared once in Acme's composition; its message is the
    ///     string of the same key with each dot written <c>_</c>.
    /// </summary>
    public static class AcmeConfirmations
    {
        /// <summary>
        ///     A customer is saved new, or with its credit limit changed, above
        ///     <see cref="Services.CustomerService.HighCreditLimit" />; its message renders the threshold
        ///     as <c>threshold</c>.
        /// </summary>
        public const string HighCreditLimit = "Acme.Customers.HighCreditLimit";
    }
}

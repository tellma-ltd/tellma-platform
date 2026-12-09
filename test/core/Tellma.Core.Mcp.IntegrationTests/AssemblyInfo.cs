// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Every class shares one deployment, its tenants, its two hosts and one fake clock: a case that
// advances the clock to expire a confirmation would expire another case's, and the cases write
// to the same centers. Running the classes one at a time keeps each case's outcome its own.
[assembly: CollectionBehavior(DisableTestParallelization = true)]

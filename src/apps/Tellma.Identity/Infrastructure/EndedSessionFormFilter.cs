// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Core.Infrastructure;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Tellma.Identity.Hosting;

namespace Tellma.Identity.Infrastructure
{
    /// <summary>
    ///     Answers a form posted from a page that was rendered while its session was live, and
    ///     arrives after the session ended. The request's sign-in cookie was refused, so it runs
    ///     signed out, and the form's antiforgery token, issued to the signed-in user, no longer
    ///     matches: the framework would answer a bare 400. Only that case is changed, and nothing is
    ///     done in the page's place: a sign-out answers with the signed-out page (the session has
    ///     already ended), and any other form with the sign-in page. A token that fails for any
    ///     other reason, or on a request whose cookie was not refused, keeps the 400.
    /// </summary>
    public sealed class EndedSessionFormFilter : IAlwaysRunResultFilter
    {
        /// <summary>The page that signs a user out, whose ended-session answer is the signed-out page.</summary>
        private const string LogoutPage = "/Account/Logout";

        /// <inheritdoc />
        public void OnResultExecuting(ResultExecutingContext context)
        {
            ArgumentNullException.ThrowIfNull(context);

            if (context.Result is not IAntiforgeryValidationFailedResult
                || !IdentityConfigurator.RefusedEndedSession(context.HttpContext))
            {
                return;
            }

            context.Result = context.ActionDescriptor is PageActionDescriptor { ViewEnginePath: LogoutPage }
                ? new RedirectToPageResult("/Account/LoggedOut", new { area = TellmaIdentityConstants.AreaName })
                : new ChallengeResult(IdentityConstants.ApplicationScheme);
        }

        /// <inheritdoc />
        public void OnResultExecuted(ResultExecutedContext context)
        {
            // Nothing to do once the response has been written.
        }
    }
}

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using System.ComponentModel.DataAnnotations;
using Tellma.Identity.Controllers.Api;
using Tellma.Identity.Infrastructure;
using Tellma.Identity.Services.Provisioning;

namespace Tellma.Identity.Controllers
{
    /// <summary>
    ///     The distribution-facing service-account API (machine-to-machine, <c>tellma_identity</c>
    ///     scope). Every call names the tenant the account belongs to, and an account is found only
    ///     for the distribution and the tenant that own it. Creating an account returns its secret
    ///     exactly once; the lost-secret path is delete and recreate. Mapped under version 1 of the management API
    ///     (<c>api/identity/v1</c>).
    /// </summary>
    /// <param name="provisioning">The client-provisioning service.</param>
    [ApiController]
    [ManagementApi(ManagementApiVersions.V1)]
    [Authorize(AuthenticationSchemes = OpenIddict.Validation.AspNetCore.OpenIddictValidationAspNetCoreDefaults.AuthenticationScheme,
        Policy = ApiPolicies.IdentityScope)]
    public sealed class ServiceAccountsController(IClientProvisioningService provisioning) : ControllerBase
    {
        /// <summary>Creates a service account and returns its credentials once.</summary>
        /// <param name="request">The account details.</param>
        /// <returns>
        ///     The created account's client id and one-time secret; 503 while the calling distribution
        ///     is being moved to another origin.
        /// </returns>
        [HttpPost("service-accounts")]
        [ManagementApiEndpoint(ManagementApiEndpoints.CreateServiceAccount)]
        public async Task<ActionResult<CreateServiceAccountResponse>> Create([FromBody] CreateServiceAccountRequest request)
        {
            ArgumentNullException.ThrowIfNull(request);

            ServiceAccountCredentials credentials;
            try
            {
                credentials = await provisioning.CreateServiceAccountAsync(
                    request.TenantId,
                    request.DisplayName,
                    [.. request.Resources],
                    ManagementApiCaller.ClientIdOf(User),
                    HttpContext.RequestAborted);
            }
            catch (ProvisioningValidationException exception)
            {
                return Problem(detail: exception.Message, statusCode: StatusCodes.Status400BadRequest);
            }
            catch (DistributionMovingException exception)
            {
                return Problem(detail: exception.Message, statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            return CreatedAtAction(
                nameof(Get),
                new { clientId = credentials.ClientId, tenantId = request.TenantId },
                new CreateServiceAccountResponse
                {
                    ClientId = credentials.ClientId,
                    ClientSecret = credentials.ClientSecret,
                });
        }

        /// <summary>Reads a service account's metadata (never the secret); scoped to the caller's own accounts.</summary>
        /// <param name="clientId">The service-account client id.</param>
        /// <param name="tenantId">The tenant the account belongs to; required of a distribution, optional for the control plane.</param>
        /// <returns>
        ///     The metadata, or 404 (including for another tenant's or distribution's account); 400
        ///     when a distribution names no tenant; 503 when the account is not found while the
        ///     calling distribution is being moved to another origin.
        /// </returns>
        [HttpGet("service-accounts/{clientId}")]
        [ManagementApiEndpoint(ManagementApiEndpoints.GetServiceAccount)]
        public async Task<ActionResult<ServiceAccountResponse>> Get(
            string clientId, [FromQuery][Range(1, int.MaxValue)] int? tenantId)
        {
            ServiceAccountDetails? details;
            try
            {
                details = await provisioning.GetServiceAccountAsync(clientId, tenantId, User, HttpContext.RequestAborted);
            }
            catch (ProvisioningValidationException exception)
            {
                return Problem(detail: exception.Message, statusCode: StatusCodes.Status400BadRequest);
            }
            catch (DistributionMovingException exception)
            {
                return Problem(detail: exception.Message, statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            return details is null
                ? NotFound()
                : Ok(new ServiceAccountResponse
                {
                    ClientId = details.ClientId,
                    DisplayName = details.DisplayName,
                    CreatedUtc = details.CreatedUtc,
                    TenantId = details.TenantId,
                });
        }

        /// <summary>Deletes a service account; scoped to the caller's own accounts.</summary>
        /// <param name="clientId">The service-account client id.</param>
        /// <param name="tenantId">The tenant the account belongs to; required of a distribution, optional for the control plane.</param>
        /// <returns>
        ///     204 on success, 404 when the caller owns no such account, 400 when a distribution names
        ///     no tenant, 503 when the account is not found while the calling distribution is being
        ///     moved to another origin.
        /// </returns>
        [HttpDelete("service-accounts/{clientId}")]
        [ManagementApiEndpoint(ManagementApiEndpoints.DeleteServiceAccount)]
        public async Task<IActionResult> Delete(string clientId, [FromQuery][Range(1, int.MaxValue)] int? tenantId)
        {
            try
            {
                return await provisioning.DeleteServiceAccountAsync(clientId, tenantId, User, HttpContext.RequestAborted)
                    ? NoContent()
                    : NotFound();
            }
            catch (ProvisioningValidationException exception)
            {
                return Problem(detail: exception.Message, statusCode: StatusCodes.Status400BadRequest);
            }
            catch (DistributionMovingException exception)
            {
                return Problem(detail: exception.Message, statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        }
    }
}

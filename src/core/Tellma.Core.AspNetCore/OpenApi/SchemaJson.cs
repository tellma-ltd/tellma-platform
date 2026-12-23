// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Tellma.Core.Abstractions.Api;

namespace Tellma.Core.AspNetCore.OpenApi
{
    // The OpenAPI generator builds every schema under a copy of the HTTP JSON options it resolves
    // (IOptions<JsonOptions>), nesting limit included: the exporter refuses a schema deeper than the
    // limit, and so does the reader the schema is parsed back with, failing the whole document. The
    // HTTP options must keep the wire's limit of 16 (spec 0016 §3.1), so the generator's services
    // that resolve those options are registered again here, each handed options built by the same
    // configuration with the document's own limit in place of the wire's.
    //
    // The same options are where a member written as bytes serialized beforehand takes its schema: the
    // exporter cannot see through the member's converter, so the contracts it reads say the type the
    // bytes are the JSON of. The HTTP options keep the real member, which writes the bytes.

    /// <summary>
    ///     The JSON options the document's schema generator reads: the host's, under the document's
    ///     nesting limit, each <see cref="PreSerializedJson{T}" /> member a member of the type its
    ///     bytes are the JSON of.
    /// </summary>
    internal static class SchemaJson
    {
        /// <summary>
        ///     Registers each of a document's services that reads the HTTP JSON options again, handed
        ///     the document's options instead; every other service keeps the HTTP options.
        /// </summary>
        /// <param name="services">The host's services, the document already added.</param>
        /// <param name="documentName">The document's name, which keys its services.</param>
        /// <exception cref="InvalidOperationException">No service of the document reads the HTTP JSON options.</exception>
        public static void Register(IServiceCollection services, string documentName)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentException.ThrowIfNullOrEmpty(documentName);
            int replaced = 0;
            for (int i = 0; i < services.Count; i++)
            {
                // --- A service keyed by the document whose constructor takes the HTTP JSON options ---
                ServiceDescriptor descriptor = services[i];
                if (!descriptor.IsKeyedService
                    || !Equals(descriptor.ServiceKey, documentName)
                    || descriptor.KeyedImplementationType is not Type implementation
                    || !ReadsJsonOptions(implementation))
                {
                    continue;
                }

                // --- The same service, its key passed as its key parameter, built over the document's options ---
                services[i] = new ServiceDescriptor(
                    descriptor.ServiceType,
                    descriptor.ServiceKey,
                    (provider, key) => ActivatorUtilities.CreateInstance(provider, implementation, key!, Options.Create(Create(provider))),
                    descriptor.Lifetime);
                replaced++;
            }

            // A generator that no longer reads the options this way would quietly fall back to the
            // wire's limit, so its absence fails composition.
            if (replaced == 0)
            {
                throw new InvalidOperationException(
                    $"The OpenAPI document '{documentName}' registers no service that reads the HTTP JSON options, so its schemas cannot take the document's nesting limit.");
            }
        }

        /// <summary>
        ///     Builds the document's JSON options: a fresh instance under every configuration the
        ///     HTTP JSON options receive, with the document's nesting limit and its reading of the
        ///     members serialized beforehand.
        /// </summary>
        /// <param name="services">The application's services.</param>
        /// <returns>The options; the HTTP JSON options are left as they are.</returns>
        public static JsonOptions Create(IServiceProvider services)
        {
            ArgumentNullException.ThrowIfNull(services);
            JsonOptions options = services.GetRequiredService<IOptionsFactory<JsonOptions>>().Create(Options.DefaultName);
            options.SerializerOptions.MaxDepth = WebOpenApi.SchemaMaxDepth;
            IList<IJsonTypeInfoResolver> chain = options.SerializerOptions.TypeInfoResolverChain;
            chain.Insert(0, new PreSerializedMembers(JsonTypeInfoResolver.Combine([.. chain])));
            return options;
        }

        /// <summary>Whether a type's constructor takes the HTTP JSON options.</summary>
        /// <param name="implementation">The type.</param>
        /// <returns>True when one of its public constructors takes them.</returns>
        private static bool ReadsJsonOptions(Type implementation)
        {
            return implementation.GetConstructors()
                .Any(static constructor => constructor.GetParameters().Any(static parameter => parameter.ParameterType == typeof(IOptions<JsonOptions>)));
        }
    }

    /// <summary>
    ///     Answers for the types with a <see cref="PreSerializedJson{T}" /> member alone: the host's
    ///     contract with each such member replaced by one of type <c>T</c>, the shape the member's
    ///     bytes have on the wire. It serves schemas only: the replaced members carry no value.
    /// </summary>
    /// <param name="host">The host's own resolvers, combined.</param>
    internal sealed class PreSerializedMembers(IJsonTypeInfoResolver host) : IJsonTypeInfoResolver
    {
        /// <inheritdoc />
        public JsonTypeInfo? GetTypeInfo(Type type, JsonSerializerOptions options)
        {
            ArgumentNullException.ThrowIfNull(type);
            ArgumentNullException.ThrowIfNull(options);

            // --- Every other type is left to the resolvers that follow ---
            if (!type.GetProperties().Any(static property => ValueOf(property.PropertyType) is not null)
                || host.GetTypeInfo(type, options) is not { Kind: JsonTypeInfoKind.Object } info)
            {
                return null;
            }

            // --- The same member in the same place: its name, its attributes and its nullability, over the bytes' type ---
            for (int i = 0; i < info.Properties.Count; i++)
            {
                JsonPropertyInfo member = info.Properties[i];
                if (ValueOf(member.PropertyType) is not Type value)
                {
                    continue;
                }

                JsonPropertyInfo described = info.CreateJsonPropertyInfo(value, member.Name);
                described.AttributeProvider = member.AttributeProvider;
                described.Order = member.Order;

                // The exporter requires a record's member through its constructor's parameter, which the
                // new member, of another type, is no longer matched to; a required member must have a setter.
                described.IsRequired = member.IsRequired || member.AssociatedParameter is { HasDefaultValue: false, IsMemberInitializer: false };
                described.Get = static _ => throw new NotSupportedException("The document's JSON options describe a member serialized beforehand; they never write one.");
                described.Set = static (_, _) => throw new NotSupportedException("The document's JSON options describe a member serialized beforehand; they never read one.");
                described.IsGetNullable = member.IsGetNullable;
                described.IsSetNullable = member.IsSetNullable;
                info.Properties[i] = described;
            }

            return info;
        }

        /// <summary>The type whose JSON a member's bytes are.</summary>
        /// <param name="member">The member's type.</param>
        /// <returns>The type; null for a member that is not serialized beforehand.</returns>
        private static Type? ValueOf(Type member)
        {
            return member.IsGenericType && member.GetGenericTypeDefinition() == typeof(PreSerializedJson<>) ? member.GetGenericArguments()[0] : null;
        }
    }
}

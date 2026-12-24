// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Tellma.Testing.Support.Performance
{
    /// <summary>
    ///     Hands over what a .NET performance test measured, as one JSON file per probe in the shape
    ///     every probe of the nightly tier writes. The job's summary script
    ///     (<c>client/scripts/performance-figures-summary.mjs</c>) gathers the files into a table and
    ///     an artifact, and adds the machine they were measured on.
    /// </summary>
    /// <remarks>
    ///     The browser suites have their own writer of the same shape
    ///     (<c>client/e2e/support/performance-figures.ts</c>), so a change here is a change there and
    ///     in the script, which refuses any other version.
    /// </remarks>
    public static class PerformanceFigures
    {
        /// <summary>The environment variable naming the folder the files go to; without it none is written.</summary>
        public const string FolderVariable = "TELLMA_FIGURES_DIR";

        /// <summary>The version of the file's shape, which the summary script checks.</summary>
        private const int FormatVersion = 1;

        /// <summary>The file's JSON: camel-case names, the rules as text, and no member for a limit a figure lacks.</summary>
        private static readonly JsonSerializerOptions Json = new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            WriteIndented = true,
            Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
        };

        /// <summary>
        ///     Writes a probe's figures to the folder <see cref="FolderVariable" /> names, when it names
        ///     one. A second run of the probe replaces the first one's file.
        /// </summary>
        /// <param name="probe">The probe's name, unique within its job.</param>
        /// <param name="conditions">The conditions of the measurement only the probe knows, by name, such as the server's version.</param>
        /// <param name="figures">The figures.</param>
        /// <param name="folder">The folder; the one the environment names when omitted.</param>
        /// <returns>The file written, or null when no folder is named.</returns>
        /// <exception cref="ArgumentException">There are no figures, or one has no samples or a sample that is not a finite number of zero or more: the probe measured nothing.</exception>
        public static string? Write(string probe, IReadOnlyDictionary<string, string> conditions, IReadOnlyList<PerformanceFigure> figures, string? folder = null)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(probe);
            ArgumentNullException.ThrowIfNull(conditions);
            ArgumentNullException.ThrowIfNull(figures);

            // --- Nothing measured is a broken probe, not a good figure ---
            if (figures.Count == 0)
            {
                throw new ArgumentException($"The probe '{probe}' has no figures: it measured nothing.", nameof(figures));
            }

            foreach (PerformanceFigure figure in figures)
            {
                if (figure.Samples.Count == 0 || figure.Samples.Any(static sample => !double.IsFinite(sample) || sample < 0))
                {
                    throw new ArgumentException($"The probe '{probe}' has no samples of '{figure.Name}', or one that is no measure.", nameof(figures));
                }
            }

            // --- The file, named for the probe ---
            folder ??= Environment.GetEnvironmentVariable(FolderVariable);
            if (string.IsNullOrWhiteSpace(folder))
            {
                return null;
            }

            _ = Directory.CreateDirectory(folder);
            string file = Path.Combine(folder, $"{FileName(probe)}.probe.json");
            File.WriteAllText(file, JsonSerializer.Serialize(new ProbeFile(FormatVersion, probe, conditions, figures), Json));
            return file;
        }

        /// <summary>A probe's name as a file name: its ASCII letters and digits in lower case, each other run of characters a dash.</summary>
        /// <param name="probe">The probe's name.</param>
        /// <returns>The file name, without its extension.</returns>
        private static string FileName(string probe)
        {
            StringBuilder name = new();
            foreach (char character in probe)
            {
                if (char.IsAsciiLetterOrDigit(character))
                {
                    _ = name.Append(char.ToLowerInvariant(character));
                }
                else if (name.Length > 0 && name[^1] != '-')
                {
                    _ = name.Append('-');
                }
            }

            return name.ToString().TrimEnd('-');
        }

        /// <summary>A probe's file.</summary>
        /// <param name="FormatVersion">The version of the shape.</param>
        /// <param name="Probe">The probe's name.</param>
        /// <param name="Conditions">The conditions only the probe knows.</param>
        /// <param name="Figures">The figures.</param>
        private sealed record ProbeFile(int FormatVersion, string Probe, IReadOnlyDictionary<string, string> Conditions, IReadOnlyList<PerformanceFigure> Figures);
    }
}

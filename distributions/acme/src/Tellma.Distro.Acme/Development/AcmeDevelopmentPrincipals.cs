// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Distro.Acme.Development
{
    // Spec 0018 §6.3's end-to-end principals (spec 0024 §13). Provisioning runs in the migrator, where
    // no identity server is reachable, so instead of inviting them the sample data binds each
    // individual to the fixed subject Acme's development identity server seeds for the same address
    // (the web host's TellmaIdentity:Seed:DevUsers), as the administrator's bootstrap binds the
    // development administrator (spec 0018 §6.1).
    /// <summary>
    ///     The principals Acme's development tenants hold beside the administrator, for the client's
    ///     end-to-end suites: individuals that sign in with an email code from a fresh checkout, and a
    ///     service account.
    /// </summary>
    public static class AcmeDevelopmentPrincipals
    {
        /// <summary>The seed tenant that alone holds <see cref="SandboxOnly" />: Acme's sandbox of tenant 1.</summary>
        public const int SandboxTenantId = 2;

        /// <summary>
        ///     The tenant that holds <see cref="StateTester" /> and no other individual: the browser
        ///     suite's host provisions it, with the state tester as its first administrator, for the
        ///     flows that change a tenant's state, which no other flow's principal may see.
        /// </summary>
        public const int StateTenantId = 9;

        /// <summary>
        ///     The tenant that holds <see cref="LanguagesTester" /> and no other individual: the browser
        ///     suite's host provisions it, with the languages tester as its first administrator, for the
        ///     flows that change a tenant's content languages, which reshape every name field of the
        ///     tenant and so no other flow's principal may see.
        /// </summary>
        public const int LanguagesTenantId = 10;

        /// <summary>
        ///     The Arabic end-to-end flows' counterpart of <see cref="LanguagesTenantId" />, which holds
        ///     <see cref="LanguagesTesterArabic" /> and no other individual.
        /// </summary>
        public const int LanguagesArabicTenantId = 11;

        /// <summary>
        ///     The tenant that holds <see cref="ImportsTester" /> and no other individual: the browser
        ///     suite's host provisions it, with the imports tester as its first administrator, for the
        ///     flows that import a workbook of more than ten thousand customers, whose rows no other
        ///     flow's principal may see.
        /// </summary>
        public const int ImportsTenantId = 12;

        /// <summary>
        ///     The Arabic end-to-end flows' counterpart of <see cref="ImportsTenantId" />, which holds
        ///     <see cref="ImportsTesterArabic" /> and no other individual.
        /// </summary>
        public const int ImportsArabicTenantId = 13;

        /// <summary>
        ///     The tenant that holds <see cref="JobsTester" /> and no other individual: the browser
        ///     suite's host provisions it, with the jobs tester as its first administrator, for the
        ///     flows that hold a background job by locking a table of the tenant's database, which no
        ///     other flow's saves may wait on, and that act on every notice of the tester's inbox.
        /// </summary>
        public const int JobsTenantId = 14;

        /// <summary>
        ///     The Arabic end-to-end flows' counterpart of <see cref="JobsTenantId" />, which holds
        ///     <see cref="JobsTesterArabic" /> and no other individual.
        /// </summary>
        public const int JobsArabicTenantId = 15;

        /// <summary>The name of the service account every development tenant holds, a member of the <c>Sales</c> role without credentials.</summary>
        public const string ServiceAccountName = "Acme Integration";

        /// <summary>The service account's name in Arabic.</summary>
        public const string ServiceAccountName2 = "تكامل أكمي";

        /// <summary>A member of the <c>Sales</c> role, in every development tenant.</summary>
        public static readonly AcmeDevelopmentPrincipal SalesMember = new(
            "sales@localhost", "00000000-0000-0000-0000-000000000002", "Sales Representative", "مندوب المبيعات");

        /// <summary>A user whose one role grants a filtered read of the centers (the sales centers alone), in every development tenant.</summary>
        public static readonly AcmeDevelopmentPrincipal CenterReader = new(
            "centers@localhost", "00000000-0000-0000-0000-000000000003", "Center Reader", "قارئ المراكز");

        /// <summary>A member of the <c>Sales</c> role in <see cref="SandboxTenantId" /> only, a user of no other tenant.</summary>
        public static readonly AcmeDevelopmentPrincipal SandboxOnly = new(
            "sandbox@localhost", "00000000-0000-0000-0000-000000000004", "Sandbox Tester", "مختبر البيئة التجريبية");

        /// <summary>
        ///     A user whose one role reads and saves the customers, in every development tenant: the
        ///     Arabic project's editor, whose account the end-to-end setup sets to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal CustomerEditor = new(
            "editor@localhost", "00000000-0000-0000-0000-000000000005", "Customer Editor", "محرر العملاء");

        /// <summary>
        ///     A member of the <c>Sales</c> role in every development tenant whose pins only the English
        ///     end-to-end flows of the pinned bar write, so no other flow sees its pins change.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal PinsEnglish = new(
            "pins-en@localhost", "00000000-0000-0000-0000-000000000006", "Pins Tester", "مختبر التثبيت");

        /// <summary>
        ///     A member of the <c>Sales</c> role in every development tenant whose pins only the Arabic
        ///     end-to-end flows of the pinned bar write; those flows set its account to Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal PinsArabic = new(
            "pins-ar@localhost", "00000000-0000-0000-0000-000000000007", "Arabic Pins Tester", "مختبرة التثبيت");

        /// <summary>
        ///     A member of the <c>Administrator</c> role in every development tenant: the Arabic project's
        ///     administrator, whose account the end-to-end setup sets to read Arabic, so the
        ///     administration pages run right to left.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AdministratorArabic = new(
            "admin-ar@localhost", "00000000-0000-0000-0000-000000000008", "Arabic Administrator", "المسؤولة");

        /// <summary>
        ///     A member of the <c>Sales</c> role in every development tenant whom only the end-to-end
        ///     flows of several tabs sign in as, so the changes those flows count (each sync of the
        ///     user's documents, each move of the user's own tags) are theirs alone.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal TabsTester = new(
            "tabs@localhost", "00000000-0000-0000-0000-000000000009", "Tabs Tester", "مختبر علامات التبويب");

        /// <summary>
        ///     A member of the <c>Administrator</c> role in every development tenant whose sessions only
        ///     the English end-to-end flows that sign out or step up use: a sign-out ends every session
        ///     its identity session started, so no other flow may share the principal.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal SessionEnglish = new(
            "session-en@localhost", "00000000-0000-0000-0000-000000000010", "Session Tester", "مختبر الجلسات");

        /// <summary>
        ///     A member of the <c>Administrator</c> role in every development tenant whose sessions only
        ///     the Arabic end-to-end flows that sign out or step up use; the end-to-end setup sets its
        ///     account to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal SessionArabic = new(
            "session-ar@localhost", "00000000-0000-0000-0000-000000000011", "Arabic Session Tester", "مختبرة الجلسات");

        /// <summary>
        ///     A member of the <c>Sales</c> role in every development tenant whose sessions only the English
        ///     end-to-end flow that signs out in another browser uses: that sign-out ends every session the
        ///     identity session started, and the email codes its next sign-in asks for are its own, so the
        ///     session testers' flows keep theirs.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal ElsewhereEnglish = new(
            "elsewhere-en@localhost", "00000000-0000-0000-0000-000000000032", "Elsewhere Tester", "مختبر الخروج عن بعد");

        /// <summary>
        ///     A member of the <c>Sales</c> role in every development tenant whose sessions only the Arabic
        ///     end-to-end flow that signs out in another browser uses; the end-to-end setup sets its account
        ///     to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal ElsewhereArabic = new(
            "elsewhere-ar@localhost", "00000000-0000-0000-0000-000000000033", "Arabic Elsewhere Tester", "مختبرة الخروج عن بعد");

        /// <summary>
        ///     A member of the <c>Administrator</c> role in every development tenant whom only the English
        ///     end-to-end flows of the administration pages sign in as: a user's, a role's and the
        ///     general settings' saves ask it for a passkey, which each flow's own browser registers, so
        ///     its saves never share a session with the flows that sign out.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal StewardEnglish = new(
            "steward-en@localhost", "00000000-0000-0000-0000-000000000012", "Steward", "المشرف");

        /// <summary>
        ///     A member of the <c>Administrator</c> role in every development tenant whom only the Arabic
        ///     end-to-end flows of the administration pages sign in as; the end-to-end setup sets its
        ///     account to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal StewardArabic = new(
            "steward-ar@localhost", "00000000-0000-0000-0000-000000000013", "Arabic Steward", "المشرفة");

        /// <summary>
        ///     A member of the user readers' role in every development tenant, which reads the users and
        ///     no role, so a user's page shows it no Access tab; the English end-to-end flows of the
        ///     administration pages sign in as it and change its own preferences, and no flow edits its
        ///     user record.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AuditorEnglish = new(
            "auditor-en@localhost", "00000000-0000-0000-0000-000000000014", "Auditor", "المدقق");

        /// <summary>
        ///     A member of the user readers' role in every development tenant whom the Arabic end-to-end
        ///     flows of the administration pages sign in as, as the English ones do the English auditor;
        ///     the end-to-end setup sets its account to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AuditorArabic = new(
            "auditor-ar@localhost", "00000000-0000-0000-0000-000000000015", "Arabic Auditor", "المدققة");

        /// <summary>
        ///     A member of the user readers' role in every development tenant whose user record only the
        ///     English nightly expiry flow edits: it grants the principal the auditors' role for a minute
        ///     and a half, then watches its Edit disable at the end, with no other flow writing the record
        ///     meanwhile.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal ExpiringEnglish = new(
            "expiring-en@localhost", "00000000-0000-0000-0000-000000000024", "Expiring Auditor", "المدقق المؤقت");

        /// <summary>
        ///     The Arabic nightly expiry flow's principal, a member of the user readers' role in every
        ///     development tenant whose record no other flow edits; the end-to-end setup sets its account
        ///     to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal ExpiringArabic = new(
            "expiring-ar@localhost", "00000000-0000-0000-0000-000000000025", "Arabic Expiring Auditor", "المدققة المؤقتة");

        /// <summary>
        ///     A member of the <c>Sales</c> role in every development tenant whose memberships only the
        ///     end-to-end flows of several tabs change: a steward grants it a role, edits that role and
        ///     ends a membership of it while the principal's tabs are open, so no other flow's tabs see
        ///     its access move.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AccessTester = new(
            "access@localhost", "00000000-0000-0000-0000-000000000026", "Access Tester", "مختبر الصلاحيات");

        /// <summary>
        ///     An administrator of <see cref="StateTenantId" /> and of no other tenant, whom only the
        ///     end-to-end flows that change that tenant's state sign in as, so no other flow's tenant
        ///     picker or pages see the tenant or its state move.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal StateTester = new(
            "state@localhost", "00000000-0000-0000-0000-000000000027", "State Tester", "مختبر الحالة");

        /// <summary>
        ///     An administrator of <see cref="LanguagesTenantId" /> and of no other tenant, whom only the
        ///     end-to-end flows that change that tenant's content languages sign in as, so no other flow's
        ///     tenant picker or pages see the tenant or its languages move.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal LanguagesTester = new(
            "languages@localhost", "00000000-0000-0000-0000-000000000028", "Languages Tester", "مختبر اللغات");

        /// <summary>
        ///     An administrator of <see cref="LanguagesArabicTenantId" /> and of no other tenant, whom only
        ///     the Arabic end-to-end flows that change that tenant's content languages sign in as; the
        ///     end-to-end setup sets its account to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal LanguagesTesterArabic = new(
            "languages-ar@localhost", "00000000-0000-0000-0000-000000000029", "Arabic Languages Tester", "مختبر اللغات بالعربية");

        /// <summary>
        ///     An administrator of <see cref="ImportsTenantId" /> and of no other tenant, whom only the
        ///     end-to-end flows that import more customers than one chunk holds sign in as, so no other
        ///     flow's tenant picker or pages see the tenant or its rows.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal ImportsTester = new(
            "imports@localhost", "00000000-0000-0000-0000-000000000030", "Imports Tester", "مختبر الاستيراد");

        /// <summary>
        ///     An administrator of <see cref="ImportsArabicTenantId" /> and of no other tenant, whom only
        ///     the Arabic end-to-end flows that import more customers than one chunk holds sign in as;
        ///     the end-to-end setup sets its account to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal ImportsTesterArabic = new(
            "imports-ar@localhost", "00000000-0000-0000-0000-000000000031", "Arabic Imports Tester", "مختبر الاستيراد بالعربية");

        /// <summary>
        ///     An administrator of <see cref="JobsTenantId" /> and of no other tenant, whom only the
        ///     end-to-end flows that stop running jobs and read their notices sign in as, so no other
        ///     flow's notices reach its inbox.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal JobsTester = new(
            "jobs@localhost", "00000000-0000-0000-0000-000000000034", "Jobs Tester", "مختبر المهام");

        /// <summary>
        ///     An administrator of <see cref="JobsArabicTenantId" /> and of no other tenant, whom only
        ///     the Arabic end-to-end flows that stop running jobs and read their notices sign in as;
        ///     the end-to-end setup sets its account to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal JobsTesterArabic = new(
            "jobs-ar@localhost", "00000000-0000-0000-0000-000000000035", "Arabic Jobs Tester", "مختبر المهام بالعربية");

        /// <summary>
        ///     A member of the <c>InvoiceApprovers</c> role in every development tenant whom only the
        ///     English end-to-end flows of the assignments sign in as: the user who hands an invoice on,
        ///     so the toasts and badges those flows read move for their own hand-offs alone.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AssignerEnglish = new(
            "sara@localhost", "00000000-0000-0000-0000-000000000020", "Sara Ahmed", "سارة أحمد");

        /// <summary>
        ///     A member of the <c>InvoiceApprovers</c> role in every development tenant whom only the
        ///     English end-to-end flows of the assignments sign in as: the user an invoice is handed to.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AssigneeEnglish = new(
            "farah@localhost", "00000000-0000-0000-0000-000000000021", "Farah Nasser", "فرح ناصر");

        /// <summary>
        ///     The Arabic end-to-end flows' counterpart of <see cref="AssignerEnglish" />, whose account
        ///     the end-to-end setup sets to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AssignerArabic = new(
            "sara-ar@localhost", "00000000-0000-0000-0000-000000000022", "Sara Ahmed", "سارة أحمد");

        /// <summary>
        ///     The Arabic end-to-end flows' counterpart of <see cref="AssigneeEnglish" />, whose account
        ///     the end-to-end setup sets to read Arabic.
        /// </summary>
        public static readonly AcmeDevelopmentPrincipal AssigneeArabic = new(
            "farah-ar@localhost", "00000000-0000-0000-0000-000000000023", "Farah Nasser", "فرح ناصر");

        /// <summary>The individuals, in the order the development identity server seeds them.</summary>
        public static IReadOnlyList<AcmeDevelopmentPrincipal> Individuals { get; } =
        [
            SalesMember, CenterReader, SandboxOnly, CustomerEditor, PinsEnglish, PinsArabic, AdministratorArabic, TabsTester, SessionEnglish, SessionArabic,
            StewardEnglish, StewardArabic, AuditorEnglish, AuditorArabic, AssignerEnglish, AssigneeEnglish, AssignerArabic, AssigneeArabic,
            ExpiringEnglish, ExpiringArabic, AccessTester, StateTester, LanguagesTester, LanguagesTesterArabic, ImportsTester, ImportsTesterArabic,
            ElsewhereEnglish, ElsewhereArabic, JobsTester, JobsTesterArabic,
        ];
    }

    /// <summary>An individual of Acme's development tenants, bound to the subject the development identity server seeds for its address.</summary>
    /// <param name="Email">The email address, which signs in with an email code.</param>
    /// <param name="Subject">The fixed identity subject.</param>
    /// <param name="Name">The name in English.</param>
    /// <param name="Name2">The name in Arabic.</param>
    public sealed record AcmeDevelopmentPrincipal(string Email, string Subject, string Name, string Name2);
}

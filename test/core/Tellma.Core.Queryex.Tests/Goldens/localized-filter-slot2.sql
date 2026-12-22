SELECT
    [T].[ItemId] AS [c0]
FROM [gl].[Items] AS [T]
LEFT JOIN [gl].[Items] AS [P1] ON [P1].[ItemId] = [T].[ParentId]
CROSS APPLY (VALUES (COALESCE([T].[Title2], [T].[Title1]))) AS [B1] ([v])
WHERE (((COALESCE([T].[ItemName2], [T].[ItemName1]) = @qx0_p0) AND (COALESCE([T].[Title2], [T].[Title1]) IS NULL)) OR ((([B1].[v] IS NULL) OR ([B1].[v] <> @qx0_p1)) AND ([T].[ItemName2] IS NULL)) OR (([P1].[ItemId] IS NOT NULL) AND (COALESCE([P1].[ItemName2], [P1].[ItemName1]) IN (@qx0_p2, @qx0_p3))))
;

-- parameters
--   @qx0_p0 : QxString QxNVarChar(4000) Literal = 'Bolt'
--   @qx0_p1 : QxString QxNVarChar(4000) Literal = 'Tool'
--   @qx0_p2 : QxString QxNVarChar(4000) Literal = 'Anvil'
--   @qx0_p3 : QxString QxNVarChar(4000) Literal = 'Enclume'
-- columns
--   0 : QxNumeric NotNull path=Id Id

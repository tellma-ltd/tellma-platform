SELECT
    [T].[ItemId] AS [c0]
FROM [gl].[Items] AS [T]
LEFT JOIN [gl].[Items] AS [P1] ON [P1].[ItemId] = [T].[ParentId]
WHERE (((COALESCE([T].[ItemName3], [T].[ItemName1]) = @qx0_p0) AND ([T].[Title1] IS NULL)) OR ((([T].[Title1] IS NULL) OR ([T].[Title1] <> @qx0_p1)) AND ([T].[ItemName2] IS NULL)) OR (([P1].[ItemId] IS NOT NULL) AND (COALESCE([P1].[ItemName3], [P1].[ItemName1]) IN (@qx0_p2, @qx0_p3))))
;

-- parameters
--   @qx0_p0 : QxString QxNVarChar(4000) Literal = 'Bolt'
--   @qx0_p1 : QxString QxNVarChar(4000) Literal = 'Tool'
--   @qx0_p2 : QxString QxNVarChar(4000) Literal = 'Anvil'
--   @qx0_p3 : QxString QxNVarChar(4000) Literal = 'Enclume'
-- columns
--   0 : QxNumeric NotNull path=Id Id

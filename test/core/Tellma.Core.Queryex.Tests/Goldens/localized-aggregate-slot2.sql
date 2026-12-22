SELECT
    MIN(COALESCE([T].[ItemName2], [T].[ItemName1])) AS [c0],
    MAX(COALESCE([T].[Title2], [T].[Title1])) AS [c1],
    COUNT_BIG(COALESCE([T].[Title2], [T].[Title1])) AS [c2],
    SUM(CAST(CASE WHEN (COALESCE([T].[ItemName2], [T].[ItemName1]) = @qx0_p0) THEN [T].[Quantity] END AS decimal(38, 0))) AS [c3]
FROM [gl].[Items] AS [T]
;

-- parameters
--   @qx0_p0 : QxString QxNVarChar(4000) Literal = 'Anvil'
-- columns
--   0 : QxString Nullable min(Name)
--   1 : QxString Nullable max(Title)
--   2 : QxNumeric NotNull count(Title)
--   3 : QxNumeric Nullable sum(Quantity, Name = 'Anvil')

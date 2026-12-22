SELECT
    COALESCE([T].[ItemName2], [T].[ItemName1]) AS [c0],
    SUM(CAST([T].[Quantity] AS decimal(38, 0))) AS [c1]
FROM [gl].[Items] AS [T]
GROUP BY COALESCE([T].[ItemName2], [T].[ItemName1])
HAVING (MIN(COALESCE([T].[ItemName2], [T].[ItemName1])) <> @qx0_p0)
ORDER BY [c0] ASC
;

-- parameters
--   @qx0_p0 : QxString QxNVarChar(4000) Literal = 'Clamp'
-- columns
--   0 : QxString NotNull key path=Name Name
--   1 : QxNumeric NotNull sum(Quantity)

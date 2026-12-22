SELECT
    COALESCE([T].[ItemName2], [T].[ItemName1]) AS [c0],
    [T].[ItemName1] AS [c1],
    COALESCE([T].[Title2], [T].[Title1]) AS [c2],
    SUM(CAST([T].[Quantity] AS decimal(38, 0))) AS [c3]
FROM [gl].[Items] AS [T]
GROUP BY COALESCE([T].[ItemName2], [T].[ItemName1]), [T].[ItemName1], COALESCE([T].[Title2], [T].[Title1])
ORDER BY [c3] DESC, [c0] ASC, [c1] ASC, [c2] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_skip : QxNumeric QxInt Literal = 1
--   @qx0_take : QxNumeric QxInt Literal = 10
-- columns
--   0 : QxString NotNull key path=Name Name
--   1 : QxString NotNull key path=Name1 Name1
--   2 : QxString Nullable key path=Title Title
--   3 : QxNumeric NotNull sum(Quantity)

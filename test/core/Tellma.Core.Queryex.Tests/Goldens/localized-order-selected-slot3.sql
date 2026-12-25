SELECT
    [T].[ItemName1] AS [c0],
    COALESCE([T].[ItemName3], [T].[ItemName1]) AS [c1],
    [T].[ItemName2] AS [c2]
FROM [gl].[Items] AS [T]
ORDER BY [c1] ASC, [c0] ASC, [T].[ItemId] ASC
OFFSET 0 ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_take : QxNumeric QxInt Literal = 3
-- columns
--   0 : QxString NotNull path=Name1 Name1
--   1 : QxString NotNull path=Name Name
--   2 : QxString Nullable path=Name2 Name2

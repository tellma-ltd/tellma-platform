SELECT
    [T].[ItemId] AS [c0]
FROM [gl].[Items] AS [T]
ORDER BY COALESCE([T].[ItemName2], [T].[ItemName1]) DESC, [T].[ItemName1] ASC, COALESCE([T].[Title2], [T].[Title1]) ASC, [c0] ASC
;

-- parameters
-- columns
--   0 : QxNumeric NotNull path=Id Id

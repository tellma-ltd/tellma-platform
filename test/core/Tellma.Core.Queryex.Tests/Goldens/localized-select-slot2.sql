SELECT
    [T].[ItemId] AS [c0],
    COALESCE([T].[ItemName2], [T].[ItemName1]) AS [c1],
    [T].[ItemName1] AS [c2],
    [T].[ItemName2] AS [c3],
    COALESCE([T].[Title2], [T].[Title1]) AS [c4],
    [T].[Motto1] AS [c5],
    COALESCE([P1].[ItemName2], [P1].[ItemName1]) AS [c6]
FROM [gl].[Items] AS [T]
LEFT JOIN [gl].[Items] AS [P1] ON [P1].[ItemId] = [T].[ParentId]
ORDER BY [c0] ASC
;

-- parameters
-- columns
--   0 : QxNumeric NotNull path=Id Id
--   1 : QxString NotNull path=Name Name
--   2 : QxString NotNull path=Name1 Name1
--   3 : QxString Nullable path=Name2 Name2
--   4 : QxString Nullable path=Title Title
--   5 : QxString Nullable path=Motto Motto
--   6 : QxString Nullable path=Parent.Name Parent.Name

-- version 1, skip 0, take 200
-- terms 1 | 2,3 | 4 | 5,6,7 | 8,9 | 10
-- identity fixture.Widget at 0
SELECT
    [T].[Id] AS [c0],
    [T].[Code] AS [c1],
    [T].[Name1] AS [c2],
    [T].[Name2] AS [c3],
    [T].[Kind] AS [c4],
    [P1].[Id] AS [c5],
    [P1].[Name1] AS [c6],
    [P1].[Name2] AS [c7],
    [T].[ImageId] AS [c8],
    [P2].[Variants] AS [c9],
    ([T].[Price] * @qx0_p1) AS [c10]
FROM [fixture].[Widgets] AS [T]
INNER JOIN [core].[Users] AS [P1] ON [P1].[Id] = [T].[CreatedById]
LEFT JOIN [core].[Blobs] AS [P2] ON [P2].[Id] = [T].[ImageId]
WHERE (([T].[Price] IS NOT NULL) AND (@qx0_p0 IS NOT NULL) AND ([T].[Price] > @qx0_p0))
ORDER BY COALESCE([T].[Name2], [T].[Name1]) ASC, COALESCE([P1].[Name2], [P1].[Name1]) DESC, [c0] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_p0 : QxNumeric Declared <- Min
--   @qx0_p1 : QxNumeric Literal = 2
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 200
-- columns
--   0 : QxNumeric NotNull [Id]
--   1 : QxString Nullable [Code]
--   2 : QxString NotNull [Name1]
--   3 : QxString Nullable [Name2]
--   4 : QxString NotNull [Kind]
--   5 : QxNumeric NotNull [CreatedBy].[Id]
--   6 : QxString NotNull [CreatedBy].[Name1]
--   7 : QxString Nullable [CreatedBy].[Name2]
--   8 : QxNumeric Nullable [ImageId]
--   9 : QxString Nullable [Image].[Variants]
--   10 : QxNumeric Nullable Price * 2

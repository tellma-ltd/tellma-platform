-- version 1, skip 0, take 10001, probe
-- terms 0,1 | 2 | 3
SELECT
    [P1].[Id] AS [c0],
    MAX([P1].[Name1]) AS [c1],
    [T].[Kind] AS [c2],
    SUM([T].[Price]) AS [c3]
FROM [fixture].[Widgets] AS [T]
INNER JOIN [core].[Users] AS [P1] ON [P1].[Id] = [T].[CreatedById]
GROUP BY [P1].[Id], [T].[Kind]
ORDER BY [c3] DESC, [c0] ASC, [c2] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 10001
-- columns
--   0 : QxNumeric NotNull key [CreatedBy].[Id]
--   1 : QxString NotNull max([CreatedBy].[Name1])
--   2 : QxString NotNull key [Kind]
--   3 : QxNumeric Nullable sum(Price)

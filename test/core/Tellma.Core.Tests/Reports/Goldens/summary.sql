-- version 1, skip 0, take 201, probe, measured
-- terms 0,1 | 2 | 3 | 4 | 5
SELECT
    [P1].[Id] AS [c0],
    MAX([P1].[Name1]) AS [c1],
    [T].[Kind] AS [c2],
    SUM([T].[Price]) AS [c3],
    COUNT_BIG(*) AS [c4],
    (SUM([T].[Price]) / COUNT_BIG(*)) AS [c5]
FROM [fixture].[Widgets] AS [T]
INNER JOIN [core].[Users] AS [P1] ON [P1].[Id] = [T].[CreatedById]
GROUP BY [P1].[Id], [T].[Kind]
HAVING (COUNT_BIG(*) > @qx0_p0)
ORDER BY [c1] ASC, [c0] ASC, [c2] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_p0 : QxNumeric Literal = 1
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 201
-- columns
--   0 : QxNumeric NotNull key [CreatedBy].[Id]
--   1 : QxString NotNull max([CreatedBy].[Name1])
--   2 : QxString NotNull key [Kind]
--   3 : QxNumeric Nullable sum(Price)
--   4 : QxNumeric NotNull count()
--   5 : QxNumeric Nullable sum(Price) / count()
-- partials
--   3 : Sum QxNumeric
--   4 : Count QxNumeric
-- measures
--   QxNumeric Nullable sum(Price)
--   QxNumeric NotNull count()
--   QxNumeric Nullable sum(Price) / count()

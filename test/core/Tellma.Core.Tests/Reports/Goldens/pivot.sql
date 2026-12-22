-- version 1, skip 0, take 250001, probe, measured
-- terms 0,1 | 2 | 3 | - | -
-- cube rows Navigation keys 0 display core.User(Id@0, Name1@1) attributes 3; columns Value keys 2; totals -,-
SELECT
    [P1].[Id] AS [c0],
    MAX([P1].[Name1]) AS [c1],
    [T].[Kind] AS [c2],
    MAX([P1].[Email]) AS [c3],
    SUM([T].[Price]) AS [c4],
    COUNT_BIG(*) AS [c5]
FROM [fixture].[Widgets] AS [T]
INNER JOIN [core].[Users] AS [P1] ON [P1].[Id] = [T].[CreatedById]
GROUP BY [P1].[Id], [T].[Kind]
HAVING (COUNT_BIG(*) > @qx0_p0)
ORDER BY [c0] ASC, [c2] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_p0 : QxNumeric Literal = 1
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 250001
-- columns
--   0 : QxNumeric NotNull key [CreatedBy].[Id]
--   1 : QxString NotNull max([CreatedBy].[Name1])
--   2 : QxString NotNull key [Kind]
--   3 : QxString Nullable max([CreatedBy].[Email])
--   4 : QxNumeric Nullable sum(Price)
--   5 : QxNumeric NotNull count()
-- partials
--   4 : Sum QxNumeric
--   5 : Count QxNumeric
-- measures
--   QxNumeric Nullable sum(Price)
--   QxNumeric Nullable sum(Price) / count()

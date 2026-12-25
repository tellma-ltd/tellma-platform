-- version 1, skip 0, take 200
-- terms 0 | 1 | 2
SELECT
    [C1].[Year] AS [c0],
    [C1].[Month] AS [c1],
    COUNT_BIG(*) AS [c2]
FROM [fixture].[Widgets] AS [T]
OUTER APPLY (SELECT [M].[Year], [M].[Month], [M].[StartDate], [M].[EndDate] FROM (SELECT TOP (1) [M].[Year], [M].[Month], [M].[StartDate], [M].[EndDate] FROM [core].[CalendarMonths] AS [M] WHERE [M].[Calendar] = @qx0_p0 AND [M].[StartDate] <= [T].[DueOn] ORDER BY [M].[StartDate] DESC) AS [M] WHERE [T].[DueOn] < [M].[EndDate]) AS [C1]
GROUP BY [C1].[Year], [C1].[Month]
ORDER BY [c0] ASC, [c1] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_p0 : QxString Literal = 'uq'
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 200
-- columns
--   0 : QxNumeric Nullable key year(DueOn, 'uq')
--   1 : QxNumeric Nullable key month(DueOn, 'uq')
--   2 : QxNumeric NotNull count()

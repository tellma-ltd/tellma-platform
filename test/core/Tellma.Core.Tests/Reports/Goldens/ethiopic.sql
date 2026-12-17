-- version 1, skip 0, take 10001, probe
-- terms 0 | 1
SELECT
    (((DATEDIFF(DAY, CONVERT(date, '00080827'), [T].[DueOn]) + 2922) - (365 * (((4 * (DATEDIFF(DAY, CONVERT(date, '00080827'), [T].[DueOn]) + 2922) + 1463) / 1461) - 1) + ((4 * (DATEDIFF(DAY, CONVERT(date, '00080827'), [T].[DueOn]) + 2922) + 1463) / 1461) / 4)) / 30 + 1) AS [c0],
    COUNT_BIG(*) AS [c1]
FROM [fixture].[Widgets] AS [T]
GROUP BY (((DATEDIFF(DAY, CONVERT(date, '00080827'), [T].[DueOn]) + 2922) - (365 * (((4 * (DATEDIFF(DAY, CONVERT(date, '00080827'), [T].[DueOn]) + 2922) + 1463) / 1461) - 1) + ((4 * (DATEDIFF(DAY, CONVERT(date, '00080827'), [T].[DueOn]) + 2922) + 1463) / 1461) / 4)) / 30 + 1)
ORDER BY [c0] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 10001
-- columns
--   0 : QxNumeric Nullable key month(DueOn, 'et')
--   1 : QxNumeric NotNull count()

-- version 1, skip 0, take 8
-- terms 0 | 1
SELECT
    DATEADD(QUARTER, DATEDIFF(QUARTER, CONVERT(date, '00010101'), [T].[DueOn]), CONVERT(date, '00010101')) AS [c0],
    SUM([T].[Price]) AS [c1]
FROM [fixture].[Widgets] AS [T]
GROUP BY DATEADD(QUARTER, DATEDIFF(QUARTER, CONVERT(date, '00010101'), [T].[DueOn]), CONVERT(date, '00010101'))
ORDER BY [c0] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 8
-- columns
--   0 : QxDate Nullable key startOfQuarter(DueOn)
--   1 : QxNumeric Nullable sum(Price)

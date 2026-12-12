-- version 1, skip 0, take 200
-- terms 0 | 1
SELECT
    [T].[Kind] AS [c0],
    COUNT_BIG(*) AS [c1]
FROM [fixture].[Widgets] AS [T]
WHERE ((@qx0_p0 IS NOT NULL) AND ([T].[Kind] = @qx0_p0))
GROUP BY [T].[Kind]
ORDER BY [c0] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_p0 : QxString Declared <- Kind
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 200
-- columns
--   0 : QxString NotNull key [Kind]
--   1 : QxNumeric NotNull count()

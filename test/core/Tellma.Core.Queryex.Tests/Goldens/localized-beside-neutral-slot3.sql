SELECT
    [T].[ItemId] AS [c0],
    COALESCE([T].[ItemName3], [T].[ItemName1]) AS [c1]
FROM [gl].[Items] AS [T]
WHERE ((COALESCE([T].[ItemName3], [T].[ItemName1]) <> @qx0_p0) AND (([T].[ItemName1] = @qx0_p1) OR ([T].[Quantity] < @qx0_p2)))
ORDER BY [c0] ASC
;

-- parameters
--   @qx0_p0 : QxString QxNVarChar(4000) Literal = 'Bolt'
--   @qx0_p1 : QxString QxNVarChar(4000) Literal = 'Anvil'
--   @qx0_p2 : QxNumeric QxDecimal(1, 0) Literal = 4
-- columns
--   0 : QxNumeric NotNull path=Id Id
--   1 : QxString NotNull path=Name Name

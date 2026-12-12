-- defaults
SELECT
    DATEADD(MONTH, DATEDIFF(MONTH, CONVERT(date, '00010101'), @qx0_p0), CONVERT(date, '00010101')) AS [c0],
    (@qx0_p1 * @qx0_p2) AS [c1]
;

-- parameters
--   @qx0_p0 : QxDate Today
--   @qx0_p1 : QxNumeric Literal = 10
--   @qx0_p2 : QxNumeric Literal = 2
-- columns
--   0 : QxDate NotNull startOfMonth(today())
--   1 : QxNumeric NotNull 10 * 2

-- version 1, skip 40, take 10
-- terms 3 | 4
-- identity fixture.WidgetPartNote at 0, child at 1, owner fixture.Widget.Parts at 2
SELECT
    [T].[Id] AS [c0],
    [P1].[Id] AS [c1],
    [P2].[Id] AS [c2],
    [T].[Text] AS [c3],
    [P1].[Ordinal] AS [c4]
FROM [fixture].[WidgetPartNotes] AS [T]
INNER JOIN [fixture].[WidgetParts] AS [P1] ON [P1].[Id] = [T].[WidgetPartId]
INNER JOIN [fixture].[Widgets] AS [P2] ON [P2].[Id] = [P1].[WidgetId]
ORDER BY [c0] DESC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_skip : QxNumeric Literal = 40
--   @qx0_take : QxNumeric Literal = 10
-- columns
--   0 : QxNumeric NotNull [Id]
--   1 : QxNumeric NotNull [WidgetPart].[Id]
--   2 : QxNumeric NotNull [WidgetPart].[Widget].[Id]
--   3 : QxString NotNull [Text]
--   4 : QxNumeric NotNull [WidgetPart].[Ordinal]

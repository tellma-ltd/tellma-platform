-- version 1, skip 0, take 250001, probe, measured
-- terms 0 | 1 | 2 | - | - | - | - | -
-- cube rows Navigation keys 0 tree 0 (id 0, parent 1) display fixture.Node(Id@0, Code@2) desc attributes 3, fixture.Node(Id@4, Code@5), 6; columns Navigation keys 1 tree 1 (id 0, parent 1) display fixture.Node(Id@0, Code@2) | Value keys 2; totals rows,columns
SELECT
    [P1].[Id] AS [c0],
    [P2].[Id] AS [c1],
    [P2].[Code] AS [c2],
    COUNT_BIG(*) AS [c3],
    MAX([P2].[Name]) AS [c4]
FROM [fixture].[Links] AS [T]
INNER JOIN [fixture].[Nodes] AS [P1] ON [P1].[Id] = [T].[NodeId]
INNER JOIN [fixture].[Nodes] AS [P2] ON [P2].[Id] = [T].[OtherNodeId]
GROUP BY [P1].[Id], [P2].[Id], [P2].[Code]
ORDER BY [c0] ASC, [c1] ASC, [c2] ASC
OFFSET @qx0_skip ROWS FETCH NEXT @qx0_take ROWS ONLY
;

-- parameters
--   @qx0_skip : QxNumeric Literal = 0
--   @qx0_take : QxNumeric Literal = 250001
-- columns
--   0 : QxNumeric NotNull key [Node].[Id]
--   1 : QxNumeric NotNull key [OtherNode].[Id]
--   2 : QxString NotNull key [OtherNode].[Code]
--   3 : QxNumeric NotNull count()
--   4 : QxString NotNull max(OtherNode.Name)
-- partials
--   3 : Count QxNumeric
--   4 : Max QxString
-- measures
--   QxNumeric NotNull count()
--   QxString Nullable max(OtherNode.Name)

-- members 0 over fixture.Node
DECLARE @qx0_v0 hierarchyid = (SELECT [x].[Node] FROM [fixture].[Nodes] AS [x] WHERE [x].[Id] = @qx0_p0);

SELECT
    [T].[Id] AS [c0],
    [T].[ParentId] AS [c1],
    [T].[Code] AS [c2],
    [T].[Name] AS [c3],
    [P1].[Id] AS [c4],
    [P1].[Code] AS [c5],
    CASE WHEN ((@qx0_v0 IS NOT NULL) AND ([T].[Node].IsDescendantOf(@qx0_v0) = 1)) THEN 1 ELSE 0 END AS [c6]
FROM [fixture].[Nodes] AS [T]
LEFT JOIN [fixture].[Nodes] AS [P1] ON [P1].[Id] = [T].[ParentId]
;

-- parameters
--   @qx0_p0 : QxNumeric Declared <- Under
-- columns
--   0 : QxNumeric NotNull [Id]
--   1 : QxNumeric Nullable [ParentId]
--   2 : QxString NotNull [Code]
--   3 : QxString NotNull [Name]
--   4 : QxNumeric Nullable [Parent].[Id]
--   5 : QxString Nullable [Parent].[Code]
--   6 : QxBool NotNull descendantOf([Id], @Under)

-- members 1 over fixture.Node
SELECT
    [T].[Id] AS [c0],
    [T].[ParentId] AS [c1],
    [T].[Code] AS [c2]
FROM [fixture].[Nodes] AS [T]
;

-- parameters
-- columns
--   0 : QxNumeric NotNull [Id]
--   1 : QxNumeric Nullable [ParentId]
--   2 : QxString NotNull [Code]

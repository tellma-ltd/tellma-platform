SELECT
    [T].[DocumentId] AS [c0]
FROM [gl].[Documents] AS [T]
LEFT JOIN [dbo].[Agents] AS [P1] ON [P1].[AgentId] = [T].[AgentFk]
WHERE (EXISTS (SELECT 1 FROM [gl].[DocumentLines] AS [X1] WHERE (([X1].[DocumentId] = [T].[DocumentId]) AND ((([X1].[AgentFk] IS NULL) AND (@qx0_p0 IS NULL)) OR (([X1].[AgentFk] IS NOT NULL) AND (@qx0_p0 IS NOT NULL) AND ([X1].[AgentFk] = @qx0_p0))))) AND (([P1].[AgentId] IS NOT NULL) AND NOT (((@qx0_p1 IS NOT NULL) AND ([P1].[AgentId] = @qx0_p1)))))
;

-- parameters
--   @qx0_p0 : QxNumeric QxDecimal Declared <- Other
--   @qx0_p1 : QxNumeric QxDecimal Declared <- Main
-- columns
--   0 : QxNumeric NotNull path=Id Id

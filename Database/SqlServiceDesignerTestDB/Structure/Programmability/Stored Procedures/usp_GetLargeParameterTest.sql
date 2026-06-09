-- 7. Large parameter count (Test Case 400775)
CREATE OR ALTER PROCEDURE usp_GetLargeParameterTest
    @param1 NVARCHAR(100) = NULL,
    @param2 INT = NULL,
    @param3 DECIMAL(10,2) = NULL,
    @param4 BIT = NULL,
    @param5 DATETIME = NULL,
    @param6 NVARCHAR(50) = NULL,
    @param7 INT = NULL,
    @param8 NVARCHAR(255) = NULL,
    @param9 DECIMAL(8,2) = NULL,
    @param10 BIT = NULL,
    @param11 NVARCHAR(100) = NULL,
    @param12 INT = NULL,
    @param13 DATETIME = NULL,
    @param14 NVARCHAR(200) = NULL,
    @param15 DECIMAL(12,4) = NULL
AS
BEGIN
    -- Return a result that incorporates many of the parameters
    SELECT 
        @param1 AS StringParam1,
        @param2 AS IntParam2,
        @param3 AS DecimalParam3,
        @param4 AS BitParam4,
        @param5 AS DateParam5,
        @param6 AS StringParam6,
        @param7 AS IntParam7,
        @param8 AS StringParam8,
        @param9 AS DecimalParam9,
        @param10 AS BitParam10,
        @param11 AS StringParam11,
        @param12 AS IntParam12,
        @param13 AS DateParam13,
        @param14 AS StringParam14,
        @param15 AS DecimalParam15,
        GETDATE() AS ProcessedDate;
END;
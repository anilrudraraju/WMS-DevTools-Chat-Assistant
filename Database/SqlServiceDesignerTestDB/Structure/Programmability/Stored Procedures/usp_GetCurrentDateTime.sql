-- Alternative simple procedures
CREATE OR ALTER PROCEDURE usp_GetCurrentDateTime
AS
BEGIN
    SELECT GETDATE() AS CurrentDateTime;
END;
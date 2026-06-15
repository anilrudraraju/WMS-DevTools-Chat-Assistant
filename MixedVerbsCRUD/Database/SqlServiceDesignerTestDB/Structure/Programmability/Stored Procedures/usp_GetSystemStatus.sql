CREATE OR ALTER PROCEDURE usp_GetSystemStatus
AS
BEGIN
    SELECT 'Online' AS SystemStatus;
END;
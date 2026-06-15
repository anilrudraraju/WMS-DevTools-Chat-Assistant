-- ==============================================
-- STORED PROCEDURES (your existing procedures)
-- ==============================================

-- 1. Simple stored procedure - no parameters, scalar return (Test Case 400769)
CREATE OR ALTER PROCEDURE usp_GetUserCount
AS
BEGIN
    SELECT COUNT(*) AS UserCount FROM Users;
END;
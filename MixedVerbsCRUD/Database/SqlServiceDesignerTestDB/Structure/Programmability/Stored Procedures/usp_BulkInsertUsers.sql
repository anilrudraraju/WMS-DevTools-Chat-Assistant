-- ==============================================
-- ADDITIONAL STORED PROCEDURES FOR COMPLEX SCENARIOS
-- ==============================================

-- Stored procedure that uses UDT table type for bulk operations
CREATE OR ALTER PROCEDURE usp_BulkInsertUsers
    @users UserTableType READONLY
AS
BEGIN
    INSERT INTO Users (Name, Email, Age, DepartmentId, Salary, HireDate)
    SELECT Name, Email, Age, DepartmentId, Salary, HireDate
    FROM @users;
    
    SELECT @@ROWCOUNT AS UsersInserted;
END;
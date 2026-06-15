CREATE OR ALTER PROCEDURE usp_GetUserCountByDepartment
    @departmentId INT
AS
BEGIN
    SELECT COUNT(*) AS UserCount 
    FROM Users 
    WHERE DepartmentId = @departmentId;
END;
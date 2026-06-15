-- Parameterless procedure that returns structured data (for Test Case 400803)
CREATE OR ALTER PROCEDURE usp_GetSystemInfo
AS
BEGIN
    SELECT 
        COUNT(*) AS TotalUsers,
        COUNT(CASE WHEN IsActive = 1 THEN 1 END) AS ActiveUsers,
        COUNT(DISTINCT DepartmentId) AS TotalDepartments,
        AVG(Salary) AS AverageSalary,
        GETDATE() AS ReportDate,
        'Online' AS SystemStatus
    FROM Users;
END;
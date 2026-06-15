-- Filter users procedure
CREATE OR ALTER PROCEDURE usp_GetUsersByFilter
    @userId INT = NULL,
    @userName NVARCHAR(100) = NULL,
    @departmentId INT = NULL,
    @isActive BIT = NULL,
    @minSalary DECIMAL(10,2) = NULL,
    @maxSalary DECIMAL(10,2) = NULL
AS
BEGIN
    SELECT 
        u.Id,
        u.Name,
        u.Email,
        u.Age,
        u.IsActive,
        u.DepartmentId,
        d.Name AS DepartmentName,
        u.Salary,
        u.HireDate,
        u.CreatedDate
    FROM Users u
    LEFT JOIN Departments d ON u.DepartmentId = d.Id
    WHERE 
        (@userId IS NULL OR u.Id = @userId)
        AND (@userName IS NULL OR u.Name LIKE '%' + @userName + '%')
        AND (@departmentId IS NULL OR u.DepartmentId = @departmentId)
        AND (@isActive IS NULL OR u.IsActive = @isActive)
        AND (@minSalary IS NULL OR u.Salary >= @minSalary)
        AND (@maxSalary IS NULL OR u.Salary <= @maxSalary);
END;
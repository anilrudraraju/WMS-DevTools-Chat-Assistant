-- Table-valued function to get users by department
CREATE OR ALTER FUNCTION fn_GetUsersByDepartment(@departmentId INT)
RETURNS TABLE
AS
RETURN
(
    SELECT 
        u.Id,
        u.Name,
        u.Email,
        u.Age,
        u.Salary,
        u.IsActive,
        u.HireDate,
        d.Name AS DepartmentName
    FROM Users u
    INNER JOIN Departments d ON u.DepartmentId = d.Id
    WHERE u.DepartmentId = @departmentId
);
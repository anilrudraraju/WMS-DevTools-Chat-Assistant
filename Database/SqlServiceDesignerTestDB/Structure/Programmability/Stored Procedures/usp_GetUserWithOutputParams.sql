-- 3. Output parameters stored procedure (Test Case 400771)
CREATE OR ALTER PROCEDURE usp_GetUserWithOutputParams
    @userId INT,
    @userName NVARCHAR(100) OUTPUT,
    @userEmail NVARCHAR(100) OUTPUT,
    @departmentName NVARCHAR(100) OUTPUT,
    @totalOrders INT OUTPUT
AS
BEGIN
    SELECT 
        @userName = u.Name,
        @userEmail = u.Email,
        @departmentName = d.Name
    FROM Users u
    LEFT JOIN Departments d ON u.DepartmentId = d.Id
    WHERE u.Id = @userId;
    
    SELECT @totalOrders = COUNT(*)
    FROM Orders o
    WHERE o.UserId = @userId;
    
    -- Also return the user data as result set
    SELECT 
        u.Id,
        u.Name,
        u.Email,
        u.Age,
        u.IsActive,
        d.Name AS DepartmentName,
        u.Salary
    FROM Users u
    LEFT JOIN Departments d ON u.DepartmentId = d.Id
    WHERE u.Id = @userId;
END;
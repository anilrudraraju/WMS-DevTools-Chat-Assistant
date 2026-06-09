-- 5. Complex return types / Multiple result sets (Test Case 400773)
CREATE OR ALTER PROCEDURE usp_GetComplexUserData
    @userId INT
AS
BEGIN
    -- Result Set 1: User basic info
    SELECT 
        u.Id,
        u.Name,
        u.Email,
        u.Age,
        u.IsActive,
        u.Salary,
        d.Name AS DepartmentName
    FROM Users u
    LEFT JOIN Departments d ON u.DepartmentId = d.Id
    WHERE u.Id = @userId;
    
    -- Result Set 2: User orders
    SELECT 
        o.Id AS OrderId,
        o.Quantity,
        o.Amount,
        o.OrderDate,
        o.Status,
        p.Name AS ProductName,
        p.Price AS ProductPrice
    FROM Orders o
    INNER JOIN Products p ON o.ProductId = p.Id
    WHERE o.UserId = @userId;
    
    -- Result Set 3: Department colleagues
    SELECT 
        u2.Id,
        u2.Name,
        u2.Email,
        u2.Salary
    FROM Users u
    INNER JOIN Users u2 ON u.DepartmentId = u2.DepartmentId
    WHERE u.Id = @userId AND u2.Id != @userId;
END;
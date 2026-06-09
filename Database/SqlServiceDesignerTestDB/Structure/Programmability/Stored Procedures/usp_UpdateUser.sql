-- Update user procedure
CREATE OR ALTER PROCEDURE usp_UpdateUser
    @userId INT,
    @name NVARCHAR(100),
    @email NVARCHAR(100),
    @age INT,
    @departmentId INT = NULL,
    @salary DECIMAL(10,2) = NULL
AS
BEGIN
    UPDATE Users 
    SET 
        Name = @name,
        Email = @email,
        Age = @age,
        DepartmentId = @departmentId,
        Salary = @salary,
        UpdatedDate = GETDATE()
    WHERE Id = @userId;
    
    -- No return value - just performs update
END;
-- 6. Operations only - no return value (Test Case 400774)
CREATE OR ALTER PROCEDURE usp_DeleteUser
    @userId INT
AS
BEGIN
    -- Delete related orders first
    DELETE FROM Orders WHERE UserId = @userId;
    
    -- Delete user
    DELETE FROM Users WHERE Id = @userId;
    
    -- No return value - just performs delete operations
END;
-- 4. Mixed input and output parameters (Test Case 400772)
CREATE OR ALTER PROCEDURE usp_ProcessUserWithOutputs
    @userId INT,
    @newSalary DECIMAL(10,2),
    @updateReason NVARCHAR(255),
    @oldSalary DECIMAL(10,2) OUTPUT,
    @salaryIncrease DECIMAL(10,2) OUTPUT,
    @updateDate DATETIME OUTPUT
AS
BEGIN
    -- Get current salary
    SELECT @oldSalary = Salary FROM Users WHERE Id = @userId;
    
    -- Calculate increase
    SET @salaryIncrease = @newSalary - @oldSalary;
    SET @updateDate = GETDATE();
    
    -- Update user salary
    UPDATE Users 
    SET Salary = @newSalary, UpdatedDate = @updateDate
    WHERE Id = @userId;
    
    -- Log the change
    INSERT INTO UserAudit (UserId, Action, OldValues, NewValues)
    VALUES (@userId, 'Salary Update', 
            CONCAT('Old Salary: ', @oldSalary, ', Reason: ', @updateReason),
            CONCAT('New Salary: ', @newSalary, ', Increase: ', @salaryIncrease));

    -- Return updated user info
    SELECT Id, Name, Email, Salary, UpdatedDate
    FROM Users 
    WHERE Id = @userId;
    
END;
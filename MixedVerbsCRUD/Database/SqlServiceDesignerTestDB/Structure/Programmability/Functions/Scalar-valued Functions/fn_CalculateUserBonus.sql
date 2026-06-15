-- ==============================================
-- CREATE FUNCTIONS
-- ==============================================

-- Scalar function to calculate user bonus
CREATE OR ALTER FUNCTION fn_CalculateUserBonus(@userId INT, @bonusPercentage DECIMAL(5,2))
RETURNS DECIMAL(10,2)
AS
BEGIN
    DECLARE @salary DECIMAL(10,2);
    DECLARE @bonus DECIMAL(10,2);
    
    SELECT @salary = Salary FROM Users WHERE Id = @userId;
    SET @bonus = @salary * (@bonusPercentage / 100);
    
    RETURN ISNULL(@bonus, 0);
END;
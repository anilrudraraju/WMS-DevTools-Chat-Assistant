-- 2. Input parameters stored procedure (Test Case 400770)
CREATE OR ALTER PROCEDURE usp_CreateUser
    @name NVARCHAR(100),
    @email NVARCHAR(100),
    @age INT,
    @isActive BIT,
    @departmentId INT,
    @salary DECIMAL(10,2),
    @hireDate DATETIME,
    @phoneNumber NVARCHAR(20) = NULL,
    @address NVARCHAR(255) = NULL,
    @city NVARCHAR(100) = NULL,
    @state NVARCHAR(50) = NULL,
    @zipCode NVARCHAR(10) = NULL
AS
BEGIN
    INSERT INTO Users (Name, Email, Age, IsActive, DepartmentId, Salary, HireDate, PhoneNumber, Address, City, State, ZipCode)
    VALUES (@name, @email, @age, @isActive, @departmentId, @salary, @hireDate, @phoneNumber, @address, @city, @state, @zipCode);
    
    SELECT SCOPE_IDENTITY() AS NewUserId;
END;
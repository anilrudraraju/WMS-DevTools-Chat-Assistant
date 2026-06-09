DROP TYPE IF EXISTS [dbo].[UserTableType];
CREATE TYPE [dbo].[UserTableType] AS TABLE (
    [Name] nvarchar(100) NOT NULL,
    [Email] nvarchar(100) NOT NULL,
    [Age] int NULL,
    [DepartmentId] int NULL,
    [Salary] decimal(10, 2) NULL,
    [HireDate] datetime NULL
);
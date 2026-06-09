ALTER TABLE [dbo].[Departments] DROP CONSTRAINT IF EXISTS [CK_Departments_Name];
ALTER TABLE [dbo].[Departments] ADD CONSTRAINT [CK_Departments_Name] CHECK (len([Name])>(0));
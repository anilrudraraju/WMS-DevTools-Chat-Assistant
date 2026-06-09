ALTER TABLE [dbo].[Users] DROP CONSTRAINT IF EXISTS [CK_Users_Salary];
ALTER TABLE [dbo].[Users] ADD CONSTRAINT [CK_Users_Salary] CHECK ([Salary]>=(0));
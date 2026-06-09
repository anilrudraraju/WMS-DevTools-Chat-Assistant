ALTER TABLE [dbo].[Users] DROP CONSTRAINT IF EXISTS [CK_Users_Email];
ALTER TABLE [dbo].[Users] ADD CONSTRAINT [CK_Users_Email] CHECK ([Email] like '%@%.%');
ALTER TABLE [dbo].[Orders] DROP CONSTRAINT IF EXISTS [CK_Orders_Amount];
ALTER TABLE [dbo].[Orders] ADD CONSTRAINT [CK_Orders_Amount] CHECK ([Amount]>=(0));
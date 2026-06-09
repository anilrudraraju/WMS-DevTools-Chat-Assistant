ALTER TABLE [dbo].[Orders] DROP CONSTRAINT IF EXISTS [CK_Orders_Quantity];
ALTER TABLE [dbo].[Orders] ADD CONSTRAINT [CK_Orders_Quantity] CHECK ([Quantity]>=(1));
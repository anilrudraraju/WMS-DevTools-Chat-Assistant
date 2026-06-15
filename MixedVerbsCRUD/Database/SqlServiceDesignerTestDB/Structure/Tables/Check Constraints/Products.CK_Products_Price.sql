ALTER TABLE [dbo].[Products] DROP CONSTRAINT IF EXISTS [CK_Products_Price];
ALTER TABLE [dbo].[Products] ADD CONSTRAINT [CK_Products_Price] CHECK ([Price]>(0));
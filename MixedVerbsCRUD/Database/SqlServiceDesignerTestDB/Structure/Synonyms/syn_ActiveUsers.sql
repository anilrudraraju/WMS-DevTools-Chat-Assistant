DROP SYNONYM IF EXISTS [dbo].[syn_ActiveUsers];
CREATE SYNONYM [dbo].[syn_ActiveUsers] FOR [vw_ActiveUsersWithOrders];
-- Trigger for order status change notifications
CREATE TRIGGER tr_OrderStatusUpdate ON Orders
AFTER UPDATE
AS
BEGIN
    IF UPDATE(Status)
    BEGIN
        INSERT INTO UserAudit (UserId, Action, OldValues, NewValues)
        SELECT 
            i.UserId,
            'Order Status Change',
            CONCAT('Order ID: ', i.Id, ', Old Status: ', d.Status),
            CONCAT('Order ID: ', i.Id, ', New Status: ', i.Status)
        FROM inserted i
        INNER JOIN deleted d ON i.Id = d.Id
        WHERE i.Status != d.Status;
    END
END;
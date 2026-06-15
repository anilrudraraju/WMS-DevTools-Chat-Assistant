-- ==============================================
-- CREATE TRIGGERS
-- ==============================================

-- Trigger for automatic audit logging on user updates
CREATE TRIGGER tr_UserAuditLog ON Users
AFTER UPDATE
AS
BEGIN
    INSERT INTO UserAudit (UserId, Action, OldValues, NewValues)
    SELECT 
        i.Id,
        'User Update',
        CONCAT('Name: ', d.Name, ', Email: ', d.Email, ', Salary: ', d.Salary),
        CONCAT('Name: ', i.Name, ', Email: ', i.Email, ', Salary: ', i.Salary)
    FROM inserted i
    INNER JOIN deleted d ON i.Id = d.Id;
END;
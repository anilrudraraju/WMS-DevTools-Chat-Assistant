-- Procedure to get all data types for testing returns
CREATE OR ALTER PROCEDURE usp_GetAllDataTypes
    @recordId INT = NULL
AS
BEGIN
    IF @recordId IS NULL
    BEGIN
        -- Return sample data with all data types
        SELECT TOP 1
            Id, StringField, BoolField, CharField, DateTimeField, GuidField,
            SByteField, ByteField, ShortField, IntField, LongField,
            FloatField, DoubleField, DecimalField, CreatedDate
        FROM DataTypeTest
        ORDER BY Id DESC;
    END
    ELSE
    BEGIN
        -- Return specific record
        SELECT 
            Id, StringField, BoolField, CharField, DateTimeField, GuidField,
            SByteField, ByteField, ShortField, IntField, LongField,
            FloatField, DoubleField, DecimalField, CreatedDate
        FROM DataTypeTest 
        WHERE Id = @recordId;
    END
END;
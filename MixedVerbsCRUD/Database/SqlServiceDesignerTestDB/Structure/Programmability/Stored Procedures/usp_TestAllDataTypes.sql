-- Procedure to test all supported data types as parameters
CREATE OR ALTER PROCEDURE usp_TestAllDataTypes
    @stringParam NVARCHAR(100) = NULL,
    @boolParam BIT = NULL,
    @charParam CHAR(1) = NULL,
    @dateTimeParam DATETIME = NULL,
    @guidParam UNIQUEIDENTIFIER = NULL,
    @sbyteParam SMALLINT = NULL,
    @byteParam TINYINT = NULL,
    @shortParam SMALLINT = NULL,
    @intParam INT = NULL,
    @longParam BIGINT = NULL,
    @floatParam REAL = NULL,
    @doubleParam FLOAT = NULL,
    @decimalParam DECIMAL(18,4) = NULL
AS
BEGIN
    -- Insert test data
    INSERT INTO DataTypeTest (
        StringField, BoolField, CharField, DateTimeField, GuidField,
        SByteField, ByteField, ShortField, IntField, LongField,
        FloatField, DoubleField, DecimalField
    )
    VALUES (
        @stringParam, @boolParam, @charParam, @dateTimeParam, @guidParam,
        @sbyteParam, @byteParam, @shortParam, @intParam, @longParam,
        @floatParam, @doubleParam, @decimalParam
    );
    
    -- Return the inserted record
    SELECT 
        Id, StringField, BoolField, CharField, DateTimeField, GuidField,
        SByteField, ByteField, ShortField, IntField, LongField,
        FloatField, DoubleField, DecimalField, CreatedDate
    FROM DataTypeTest 
    WHERE Id = SCOPE_IDENTITY();
END;
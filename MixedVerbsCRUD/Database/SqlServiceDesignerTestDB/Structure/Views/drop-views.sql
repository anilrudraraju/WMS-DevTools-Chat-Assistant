DECLARE @sql NVARCHAR(MAX) = N'';

SELECT @sql += '
DROP VIEW [' + s.name + '].[' + v.name + '];'
FROM sys.views v
JOIN sys.schemas s ON v.schema_id = s.schema_id
WHERE s.name = 'dbo';

EXEC sp_executesql @sql;

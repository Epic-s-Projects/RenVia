-- Extrai o schema "public" em formato texto determinístico (uma linha por item),
-- para comparar renvia_ref (scripts SQL) com renvia_test (migrations).
-- Formato: seção|tabela|...

-- Colunas. format_type() é usado em vez de data_type/datetime_precision porque
-- só ele distingue "timestamp with time zone" de "timestamp(6) with time zone".
SELECT 'coluna', c.table_name, c.ordinal_position, c.column_name,
       format_type(a.atttypid, a.atttypmod), c.is_nullable,
       coalesce(c.column_default, '')
FROM information_schema.columns c
JOIN pg_attribute a
  ON a.attrelid = format('%I.%I', c.table_schema, c.table_name)::regclass
 AND a.attname = c.column_name
WHERE c.table_schema = 'public'
ORDER BY c.table_name COLLATE "C", c.ordinal_position;

-- Constraints (PK, UNIQUE, CHECK, FK, NOT NULL). confdeltype: a=NO ACTION,
-- r=RESTRICT, c=CASCADE, n=SET NULL, d=SET DEFAULT; vazio para não-FK.
SELECT 'constraint', t.relname, con.conname, con.contype,
       pg_get_constraintdef(con.oid), trim(con.confdeltype)
FROM pg_constraint con
JOIN pg_class t ON t.oid = con.conrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
ORDER BY t.relname COLLATE "C", con.conname COLLATE "C";

-- Índices (inclui os criados implicitamente por PK/UNIQUE e os parciais).
SELECT 'indice', tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename COLLATE "C", indexname COLLATE "C";

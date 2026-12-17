CREATE TABLE IF NOT EXISTS premios_estado (id INTEGER PRIMARY KEY CHECK (id = 1), categoria INTEGER NOT NULL DEFAULT 0, fase TEXT NOT NULL DEFAULT 'espera', abierta_ms INTEGER);
INSERT OR IGNORE INTO premios_estado (id, categoria, fase) VALUES (1, 0, 'espera');
CREATE TABLE IF NOT EXISTS premios_ingresos (usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id), participante_id INTEGER UNIQUE, primer_ms INTEGER NOT NULL, ultimo_ms INTEGER NOT NULL, visitas INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS premios_votos (categoria_id INTEGER NOT NULL, votante_id INTEGER NOT NULL, candidato_id INTEGER NOT NULL, creado_ms INTEGER NOT NULL, PRIMARY KEY (categoria_id, votante_id));
CREATE TABLE IF NOT EXISTS premios_desempates (categoria_id INTEGER PRIMARY KEY, ganador_id INTEGER NOT NULL, reto TEXT, creado_ms INTEGER NOT NULL);

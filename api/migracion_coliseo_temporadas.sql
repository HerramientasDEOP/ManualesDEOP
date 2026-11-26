ALTER TABLE coliseo_retos ADD COLUMN temporada TEXT NOT NULL DEFAULT 'Diciembre';
UPDATE coliseo_retos SET temporada = 'Noviembre' WHERE numero IN (1, 2);
UPDATE coliseo_retos SET temporada = 'Diciembre' WHERE numero >= 3;
INSERT OR IGNORE INTO coliseo_retos (numero, titulo, pregunta, opciones, correcta, abre_ms, cierra_ms, publicado, temporada) VALUES (5, 'Reto #5', '', '[]', 0, 1797224400000, 1797829199999, 0, 'Diciembre'), (6, 'Reto #6', '', '[]', 0, 1797829200000, 1798433999999, 0, 'Diciembre'), (7, 'Reto #7', '', '[]', 0, 1798434000000, 1799038799999, 0, 'Diciembre');
SELECT numero, titulo, temporada, publicado, (SELECT COUNT(*) FROM coliseo_intentos i WHERE i.reto_id = r.id) AS intentos FROM coliseo_retos r ORDER BY numero;
